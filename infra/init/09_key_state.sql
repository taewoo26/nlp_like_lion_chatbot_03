-- 종합: HMAC 키 버전 (키 교체). 새 DB에서는 08_admin_grants.sh 다음에 자동 실행된다.
-- 이미 있는 DB에는 한 번 실행한다. 여러 번 실행해도 안전하다.
--   docker compose -p pii_starter --env-file .env -f infra/compose.yaml exec -T db psql -U admin -d pii_rag -1 -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/09_key_state.sql
--
-- 키 값은 DB에 두지 않는다(.env 의 HMAC_KEY / HMAC_KEY_V{n}). 여기에는 번호·fingerprint·상태만 둔다.
--   서버(chat.answer)와 적재는 요청·작업마다 active 번호를 읽어 그 번호의 키로 토큰을 만든다 (starter/db.active_key_version).
--   교체는 토큰 치환과 active 번호 변경을 한 트랜잭션으로 커밋한다 (tools 쪽 교체 작업, 설계 문서 'HMAC 키 교체 설계안').
-- policy 스키마에 둔 이유: 검색 계정(pii_search)·복원 함수(vault_user)가 이미 policy 를 읽을 수 있고,
--   policy.policy_state 처럼 '지금 상태' 한 줄을 두는 표와 같은 성격이다. rag_user 에는 vault 스키마 권한이 없다.

CREATE TABLE IF NOT EXISTS policy.key_state (
    version       INTEGER     PRIMARY KEY,
    fingerprint   TEXT,                                   -- sha256(키) 앞 16자리. NULL = 아직 확인 전(교체 전 1번)
    status        TEXT        NOT NULL,                   -- pending(준비) / active(사용 중) / retired(폐기)
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    activated_at  TIMESTAMPTZ,
    retired_at    TIMESTAMPTZ,
    CONSTRAINT key_state_status_chk CHECK (status IN ('pending', 'active', 'retired')),
    CONSTRAINT key_state_fingerprint_fmt CHECK (fingerprint IS NULL OR fingerprint ~ '^[0-9a-f]{16}$')
);
ALTER TABLE policy.key_state OWNER TO rag_user;
CREATE UNIQUE INDEX IF NOT EXISTS key_state_one_active ON policy.key_state ((true)) WHERE status = 'active';

-- 처음 상태: 지금 .env 의 HMAC_KEY 가 1번 키 (HMAC_KEY_V1 이 없으면 HMAC_KEY 를 1번으로 쓴다)
INSERT INTO policy.key_state (version, status, activated_at)
VALUES (1, 'active', now())
ON CONFLICT (version) DO NOTHING;

-- 질문마다 실제로 쓴 키 번호. NULL = 이 칸이 생기기 전의 질문(1번 키)
ALTER TABLE audit.query_log ADD COLUMN IF NOT EXISTS key_version INTEGER;

-- 권한: 읽기는 검색·적재·복원 함수, 쓰기는 교체 작업(app_reset). 감사 로그 칸은 기존 INSERT 권한으로 쓴다.
GRANT USAGE ON SCHEMA policy TO pii_ingest;               -- pii_search·vault_user 는 06_grants.sh 에서 이미 USAGE
GRANT SELECT ON policy.key_state TO pii_search, pii_ingest, vault_user;
GRANT INSERT, UPDATE ON policy.key_state TO pii_reset;
-- 교체(tools/rotate_hmac.py --apply, app_reset 계정)는 새 토큰 행을 넣고 옛 토큰 행을 지운다.
-- 적재 계정(pii_ingest)은 여전히 토큰을 지울 수 없다 (06_grants.sh '토큰은 지우지 않음').
GRANT DELETE ON vault.token_map TO pii_reset;

COMMENT ON TABLE policy.key_state IS 'HMAC 키 버전 (키 값은 .env, 여기에는 번호·fingerprint·상태만)';
COMMENT ON COLUMN policy.key_state.version IS '키 번호 (.env 의 HMAC_KEY_V{번호})';
COMMENT ON COLUMN policy.key_state.fingerprint IS 'sha256(키) 앞 16자리. 서버·적재가 자기 키와 맞는지 확인';
COMMENT ON COLUMN policy.key_state.status IS 'pending / active(1개만) / retired';
COMMENT ON COLUMN audit.query_log.key_version IS '그 질문을 가명처리한 HMAC 키 번호 (NULL = 1번)';
