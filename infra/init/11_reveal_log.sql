-- 종합: 관리실 '원문 보기' 켜기 기록 (2026-12-04). 새 DB에서는 10_key_rotation_log.sql 다음에 자동 실행된다.
-- 이미 있는 DB에는 한 번 실행한다. 여러 번 실행해도 안전하고, 데이터는 지우지 않는다(규칙·함수만 바꾼다).
--   docker compose -p pii_starter --env-file .env -f infra/compose.yaml exec -T db psql -U admin -d pii_rag -1 -v ON_ERROR_STOP=1 -f /docker-entrypoint-initdb.d/11_reveal_log.sql
--
-- 기록 기준
--   - 관리실 상단 '원문 보기'를 켤 때 audit.restore_log 에 mode='reveal' 1행(누가·언제·사유)을 남긴다. 토큰은 비운다.
--     기록이 실패하면 원문 보기가 켜지지 않는다 (service/app.py verify_password).
--   - 그 뒤 관리실 문서 상세 복원(vault.restore_doc_token)은 같은 request_id 로 토큰마다 남아 한 묶음으로 보인다.
--   - 관리실 목록 화면(토큰·인물·탐지 검수)은 켜기 기록으로 갈음한다.
--   - 채팅 화면의 원복·부분 공개는 지금처럼 토큰 단위 기록만 한다 (질문 기록 query_log 와 request_id 로 이어짐).

-- 1. restore_log 규칙: reveal 행만 token·label 을 비울 수 있고, 사유는 반드시 있어야 한다.
--    기존 행(full·partial)은 token·label 이 모두 있으므로 새 규칙을 그대로 통과한다.
ALTER TABLE audit.restore_log ALTER COLUMN token DROP NOT NULL;
ALTER TABLE audit.restore_log ALTER COLUMN label DROP NOT NULL;
ALTER TABLE audit.restore_log DROP CONSTRAINT IF EXISTS restore_log_mode_chk;
ALTER TABLE audit.restore_log ADD CONSTRAINT restore_log_mode_chk CHECK (mode IN ('full', 'partial', 'reveal'));
ALTER TABLE audit.restore_log DROP CONSTRAINT IF EXISTS restore_log_token_fmt;
ALTER TABLE audit.restore_log ADD CONSTRAINT restore_log_token_fmt CHECK (
    (mode = 'reveal' AND token IS NULL AND label IS NULL AND coalesce(btrim(reason), '') <> '')
    OR (mode <> 'reveal' AND token ~ '^<[A-Z_]+_[0-9a-f]+>$' AND label IS NOT NULL)
);

-- 2. 기록 함수: 활성 보안 관리자(is_admin, Lv2)인지·사유가 있는지 확인하고 1행을 남긴다.
--    다른 복원 함수처럼 SECURITY DEFINER(소유자 vault_user)라 서버 계정에는 INSERT 권한을 주지 않는다.
CREATE OR REPLACE FUNCTION vault.log_reveal(p_request_id text, p_user_id text, p_reason text)
RETURNS void LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    v_level smallint;
BEGIN
    SELECT access_level INTO v_level
      FROM policy.users
     WHERE user_id = p_user_id AND is_active AND is_admin;
    IF v_level IS DISTINCT FROM 2 THEN
        RAISE EXCEPTION '원문 보기 권한이 없습니다 (user_id=%)', p_user_id USING ERRCODE = '42501';
    END IF;

    IF coalesce(btrim(p_reason), '') = '' THEN
        RAISE EXCEPTION '원문 보기 사유가 필요합니다' USING ERRCODE = '22023';
    END IF;

    INSERT INTO audit.restore_log (request_id, user_id, level, token, label, mode, reason)
    VALUES (p_request_id, p_user_id, v_level, NULL, NULL, 'reveal', p_reason);
END;
$$;
ALTER FUNCTION vault.log_reveal(text, text, text) OWNER TO vault_user;
REVOKE ALL ON FUNCTION vault.log_reveal(text, text, text) FROM PUBLIC;

-- 3. 권한: 검색 서비스 계정(pii_search → app_search)이 함수만 실행한다 (restore_doc_token 과 같은 방식)
GRANT EXECUTE ON FUNCTION vault.log_reveal(text, text, text) TO pii_search;

COMMENT ON FUNCTION vault.log_reveal(text, text, text) IS '관리실 원문 보기 켜기 기록 (restore_log mode=reveal, 토큰 없음)';
