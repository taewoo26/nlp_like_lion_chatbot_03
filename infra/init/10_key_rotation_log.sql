-- 종합: HMAC 키 교체 이력 (키 교체 3단계, 관리자 화면·CLI 공통). 새 DB에서는 09_key_state.sql 다음에 자동 실행된다.
-- 이미 있는 DB에는 한 번 실행한다. 여러 번 실행해도 안전하다.
--   docker compose -p pii_starter --env-file .env -f infra/compose.yaml exec -T db psql -U admin -d pii_rag -1 -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/10_key_rotation_log.sql
--
-- 단계(prepare/dry_run/apply/finish)가 끝날 때마다 1행을 남긴다(성공·실패 모두). 다른 감사 로그처럼 INSERT 만 하고 고치지 않는다.
-- 키 값은 남기지 않는다. 번호·fingerprint·건수·시간·결과만 둔다.
-- 기록은 교체 작업과 같은 계정(app_reset, tools/rotate_hmac.py)이 쓴다. 관리자 화면의 이력 조회도 같은 계정으로 읽는다.

CREATE TABLE IF NOT EXISTS audit.key_rotation_log (
    log_id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    step            TEXT        NOT NULL,                 -- prepare / dry_run / apply / finish
    actor           TEXT        NOT NULL,                 -- 관리자 화면: 사번, CLI: 'cli'
    from_version    INTEGER,                              -- 교체 전 active 번호
    to_version      INTEGER,                              -- 새(pending) 번호
    fingerprint     TEXT,                                 -- to_version 키의 sha256 앞 16자리
    rows_changed    JSONB       NOT NULL DEFAULT '{}',    -- 표별 바뀐(바뀔) 행 수
    seconds         JSONB       NOT NULL DEFAULT '{}',    -- 단계별 걸린 시간(초)
    result          TEXT        NOT NULL,                 -- success / failed
    error_summary   TEXT,
    CONSTRAINT key_rotation_log_step_chk CHECK (step IN ('prepare', 'dry_run', 'apply', 'finish')),
    CONSTRAINT key_rotation_log_result_chk CHECK (result IN ('success', 'failed')),
    CONSTRAINT key_rotation_log_fingerprint_fmt CHECK (fingerprint IS NULL OR fingerprint ~ '^[0-9a-f]{16}$')
);
ALTER TABLE audit.key_rotation_log OWNER TO rag_user;
CREATE INDEX IF NOT EXISTS key_rotation_log_created ON audit.key_rotation_log (created_at);

-- 권한: 교체 계정(pii_reset → app_reset)만 쓰고 읽는다. UPDATE·DELETE 는 어느 계정에도 주지 않는다.
GRANT USAGE ON SCHEMA audit TO pii_reset;
GRANT SELECT, INSERT ON audit.key_rotation_log TO pii_reset;

COMMENT ON TABLE audit.key_rotation_log IS 'HMAC 키 교체 이력 (단계마다 1행, 키 값 없음)';
COMMENT ON COLUMN audit.key_rotation_log.step IS 'prepare / dry_run / apply / finish';
COMMENT ON COLUMN audit.key_rotation_log.actor IS '실행자 사번 (CLI 는 cli)';
COMMENT ON COLUMN audit.key_rotation_log.from_version IS '교체 전 active 키 번호';
COMMENT ON COLUMN audit.key_rotation_log.to_version IS '새 키 번호';
COMMENT ON COLUMN audit.key_rotation_log.fingerprint IS '새 키 fingerprint (sha256 앞 16자리)';
COMMENT ON COLUMN audit.key_rotation_log.rows_changed IS '표별 바뀐(dry_run 은 바뀔) 행 수';
COMMENT ON COLUMN audit.key_rotation_log.seconds IS '단계별 걸린 시간(초)';
COMMENT ON COLUMN audit.key_rotation_log.result IS 'success / failed';
COMMENT ON COLUMN audit.key_rotation_log.error_summary IS '실패 사유 (예외 종류와 메시지)';
