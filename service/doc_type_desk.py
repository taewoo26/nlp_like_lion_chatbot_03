"""관리실 '문서 종류' 탭: 정책에 없는 새 문서 종류를 관리자가 확인하고 등록·수정·취소한다.

- 정책에 없는 종류의 문서는 등록 전까지 개인정보 담당자(is_admin)만 본다 (can_view_doc: 모르면 막는다).
- 등록·수정 값은 policy.doc_type_level 에 저장한다. 정책 버전 올리기와 변경 기록(audit.policy_change_log)은
  팀이 만든 DB 트리거(policy.tg_policy_change)가 자동으로 한다. 여기서는 app.user_id(사번)만 지정한다.
- 서버의 권한 판정은 yaml 정책(초기값) 위에 '관리자 화면에서 바꾼 종류'만 얹어서 쓴다 (current_policy).
  관리자가 건드린 적 없는 종류는 yaml 값 그대로라, 기존 동작은 바뀌지 않는다.
- 등록·수정·취소와 목록 보기는 모두 is_admin 만 할 수 있다.
"""
from __future__ import annotations

import threading
import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from policy.access_policy import (CATEGORY_BASE_LEVEL, AccessPolicy, check_doc_type_entry,
                                  with_overrides)
from policy.seed_sql import SEED_USER
from starter import db

CHECK_SECONDS = 5                         # 정책 버전을 다시 확인하는 간격 (초). 이 서버에서 바꾼 건 바로 반영
PREVIEW_CHARS = 300                       # 미리보기로 보여 줄 가명 본문 길이
SAMPLES = 3                               # 미등록 종류마다 보여 줄 예시 문서 수

# 관리자가 화면에서 등록·수정한 행만 읽는다. 처음 넣은 초기값 행(updated_by = 'seed')은 yaml 과 같은 값이라 제외
OVERRIDES_SQL = f"""
SELECT d.doc_type, d.min_level, d.category
  FROM policy.doc_type_level d
 WHERE d.updated_by <> '{SEED_USER}'
"""

_lock = threading.Lock()
_cache = {"version": None, "policy": None, "checked": 0.0}   # 마지막으로 읽은 정책 버전·정책·확인 시각


def _load(base: AccessPolicy):
    """DB 에서 정책 버전과 관리자 변경분을 읽어 합친 정책을 만든다."""
    with db.rag_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT version FROM policy.policy_state WHERE policy_state_id = 1")
        row = cur.fetchone()
        version = row[0] if row else 0
        cur.execute(OVERRIDES_SQL)
        rows = cur.fetchall()
    return version, with_overrides(base, rows)


def current_policy(base: AccessPolicy) -> AccessPolicy:
    """검색 권한 판정에 쓸 정책. 몇 초마다 정책 버전을 확인하고, 바뀌었으면 다시 읽는다.

    DB 를 못 읽으면 마지막으로 읽은 정책을 계속 쓴다 (처음부터 못 읽으면 yaml 정책)."""
    now = time.monotonic()
    with _lock:
        if _cache["policy"] is not None and now - _cache["checked"] < CHECK_SECONDS:
            return _cache["policy"]
        try:
            version, policy = _load(base)
        except Exception:                                # DB 일시 오류: 직전 정책 유지
            _cache["checked"] = now
            return _cache["policy"] or base
        _cache.update(version=version, policy=policy, checked=now)
        return policy


def _invalidate():
    """이 서버에서 정책을 바꾼 직후: 다음 질문부터 바로 새 정책을 쓰게 한다."""
    with _lock:
        _cache["checked"] = 0.0


class _SaveBody(BaseModel):
    doc_type: str = Field(min_length=1, max_length=50)
    min_level: int = Field(ge=0, le=2)
    category: str
    rationale: str = Field(min_length=1, max_length=300)     # 이렇게 정한 이유 (감사 기록에 남김)


class _CancelBody(BaseModel):
    doc_type: str = Field(min_length=1, max_length=50)
    note: str = Field(min_length=1, max_length=300)          # 취소·되돌리는 이유


def make_router(admin_required, base_policy: AccessPolicy) -> APIRouter:
    """admin_required: Lv2 로그인 확인 함수. base_policy: yaml 에서 읽은 정책 (서버 시작 때 한 번)."""
    router = APIRouter()

    def privacy_admin(user: dict = Depends(admin_required)):
        """문서 종류 관리는 Lv2 중에서도 개인정보 담당자(is_admin)만."""
        if not user.get("is_admin"):
            raise HTTPException(status_code=403, detail="문서 종류 관리는 개인정보 담당자(is_admin)만 할 수 있습니다.")
        return user

    def _row_json(doc_type, min_level, category, rationale):
        return {"doc_type": doc_type, "min_level": min_level, "category": category, "rationale": rationale}

    def _version(cur):
        cur.execute("SELECT version FROM policy.policy_state WHERE policy_state_id = 1")
        row = cur.fetchone()
        return row[0] if row else None

    @router.get("/api/admin/doc-type-policy")
    def overview(user: dict = Depends(privacy_admin)):
        """미등록 종류(건수·첫 적재·예시)와 등록된 종류(레벨·분류·출처·건수) 목록."""
        policy = current_policy(base_policy)
        with db.rag_conn() as conn, conn.cursor() as cur:
            cur.execute("""SELECT doc_type, COUNT(DISTINCT doc_id), MIN(created_at)
                             FROM rag.chunks WHERE doc_type IS NOT NULL
                            GROUP BY doc_type""")
            counts = {t: (n, first) for t, n, first in cur.fetchall()}           # 종류별 문서 수·첫 적재
            cur.execute(OVERRIDES_SQL.replace("d.doc_type, d.min_level, d.category",
                                              "d.doc_type, d.rationale, d.updated_by, d.updated_at"))
            edited = {t: (r, by, at) for t, r, by, at in cur.fetchall()}        # 관리자가 바꾼 종류
            unregistered = sorted(t for t in counts if not policy.is_registered(t))
            samples = {}
            if unregistered:
                cur.execute("""SELECT doc_type, doc_id, left(masked_text, %s)
                                 FROM (SELECT doc_type, doc_id, masked_text,
                                              row_number() OVER (PARTITION BY doc_type ORDER BY doc_id) AS rn
                                         FROM rag.chunks
                                        WHERE chunk_idx = 0 AND doc_type = ANY(%s)) s
                                WHERE rn <= %s ORDER BY doc_type, doc_id""",
                            (PREVIEW_CHARS, unregistered, SAMPLES))
                for t, doc_id, text in cur.fetchall():
                    samples.setdefault(t, []).append({"doc_id": doc_id, "preview": text})   # 가명 본문만
        reg = []
        for t in sorted(policy.min_levels):
            n, first = counts.get(t, (0, None))
            e = edited.get(t)
            reg.append({"doc_type": t, "min_level": policy.min_levels[t],
                        "category": (policy.categories or {}).get(t),
                        "source": "관리자" if e else "기본",                     # 기본 = yaml 초기값
                        "in_base": t in base_policy.min_levels,                 # 기본 종류면 취소 = 기본값으로 되돌리기
                        "rationale": e[0] if e else None,
                        "updated_by": e[1] if e else None,
                        "updated_at": e[2].isoformat() if e and e[2] else None,
                        "docs": n})
        return {"unregistered": [{"doc_type": t, "docs": counts[t][0],
                                  "first_at": counts[t][1].isoformat() if counts[t][1] else None,
                                  "samples": samples.get(t, [])} for t in unregistered],
                "registered": reg,
                "categories": CATEGORY_BASE_LEVEL}

    @router.post("/api/admin/doc-type-policy")
    def save(body: _SaveBody, user: dict = Depends(privacy_admin)):
        """새 종류 등록 또는 등록된 종류의 레벨·분류 수정."""
        err = check_doc_type_entry(body.doc_type, body.min_level, body.category)
        if err:
            raise HTTPException(status_code=400, detail=err)
        before = current_policy(base_policy)
        with db.rag_conn() as conn, conn.cursor() as cur:
            cur.execute("SELECT set_config('app.user_id', %s, true)", (user["user_id"],))   # 트리거가 수정자·변경 기록에 씀
            cur.execute("SELECT min_level, category, rationale FROM policy.doc_type_level WHERE doc_type = %s FOR UPDATE",
                        (body.doc_type,))
            row = cur.fetchone()
            if before.is_registered(body.doc_type):                              # 지금 적용 중인 값 (yaml 또는 관리자)
                old = _row_json(body.doc_type, before.min_levels[body.doc_type],
                                (before.categories or {}).get(body.doc_type), row[2] if row else None)
                action = "update"
            else:
                old, action = None, "insert"
            if old and old["min_level"] == body.min_level and old["category"] == body.category:
                return {"ok": True, "changed": False}                            # 바뀐 게 없으면 기록하지 않음
            cur.execute("""INSERT INTO policy.doc_type_level (doc_type, min_level, category, rationale)
                           VALUES (%s, %s, %s, %s)
                           ON CONFLICT (doc_type) DO UPDATE
                              SET min_level = EXCLUDED.min_level, category = EXCLUDED.category,
                                  rationale = EXCLUDED.rationale""",
                        (body.doc_type, body.min_level, body.category, body.rationale))
            conn.commit()                                                        # 트리거: 정책 버전 +1, 변경 기록
            version = _version(cur)
        _invalidate()
        return {"ok": True, "changed": True, "action": action, "policy_version": version}

    @router.post("/api/admin/doc-type-policy/cancel")
    def cancel(body: _CancelBody, user: dict = Depends(privacy_admin)):
        """관리자 변경 취소. 새로 등록한 종류는 다시 '미등록'(관리자만 열람), 기본 종류는 yaml 기본값으로."""
        with db.rag_conn() as conn, conn.cursor() as cur:
            cur.execute(OVERRIDES_SQL.replace("d.doc_type, d.min_level, d.category",
                                              "d.doc_type, d.min_level, d.category, d.rationale")
                        + " AND d.doc_type = %s FOR UPDATE", (body.doc_type,))
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="관리자가 등록·수정한 문서 종류가 아닙니다.")
            cur.execute("SELECT set_config('app.user_id', %s, true)", (user["user_id"],))   # 트리거가 변경 기록에 씀
            # 취소 이유를 기록에 남기려고 근거 칸을 이유로 바꾼 뒤 지운다 (한 트랜잭션이라 정책 버전은 한 번만 오름)
            cur.execute("UPDATE policy.doc_type_level SET rationale = %s WHERE doc_type = %s",
                        ("[취소] " + body.note, body.doc_type))
            cur.execute("DELETE FROM policy.doc_type_level WHERE doc_type = %s", (body.doc_type,))
            conn.commit()                                                        # 트리거: 정책 버전 +1, 변경 기록
            version = _version(cur)
        _invalidate()
        return {"ok": True, "policy_version": version,
                "now": "기본값" if body.doc_type in base_policy.min_levels else "미등록 (개인정보 담당자만 열람)"}

    return router
