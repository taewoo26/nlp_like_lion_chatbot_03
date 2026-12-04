-- 11_doc_type_hold.sql — 관리실 '문서 종류 관리'의 보류 목록
--
-- 정책에 없는 새 문서 종류 중 관리자가 "지금은 등록하지 않음"으로 정한 종류.
-- 보류한 종류의 문서는 지우지 않고 미등록 그대로(개인정보 담당자만 열람) 두되,
-- '새 문서 종류' 목록과 대시보드 알림에서는 뺀다. 보류 해제하면 다시 목록에 나온다.
-- 등록하면 보류는 자동으로 풀린다 (service/doc_type_desk.py).
--
-- 바뀔 때마다 기존 트리거(policy.tg_policy_change)가 audit.policy_change_log 에 기록하고 정책 버전을 올린다.
-- 이미 만든 DB 에도 그대로 실행할 수 있다 (여러 번 실행해도 안전).

CREATE TABLE IF NOT EXISTS policy.doc_type_hold (
    doc_type   text PRIMARY KEY CHECK (doc_type = btrim(doc_type) AND length(doc_type) BETWEEN 1 AND 50),
    reason     text NOT NULL CHECK (length(btrim(reason)) > 0),          -- 보류 이유
    updated_by text,                                                    -- 처리자 (트리거가 app.user_id 로 채움)
    updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE policy.doc_type_hold IS '보류한 미등록 문서 종류. 문서는 그대로(개인정보 담당자만 열람), 새 종류 목록·알림에서만 뺀다';
ALTER TABLE policy.doc_type_hold OWNER TO rag_user;

CREATE OR REPLACE TRIGGER doc_type_hold_updated_by
    BEFORE INSERT OR UPDATE ON policy.doc_type_hold
    FOR EACH ROW EXECUTE FUNCTION policy.tg_set_updated_by();

CREATE OR REPLACE TRIGGER doc_type_hold_change_log
    AFTER INSERT OR UPDATE OR DELETE ON policy.doc_type_hold
    FOR EACH ROW EXECUTE FUNCTION policy.tg_policy_change();
