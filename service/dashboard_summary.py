"""관리실 대시보드 '창구 한눈에' 영역용 집계 (숫자만, 질의 원문·토큰 원문은 내보내지 않는다).

- 오늘·어제 비교: 질의 수, 질문한 사람 수, 원문 복원 수, 적재 문서 수
- 최근 7일 요일별 질의 수 + 그 전 7일 합계 (증감 비교용)
- 최근 7일 답변 결과 비율 (audit.query_log.state)
- 최근 원문 복원 기록 (누가·언제·무엇을·왜)
- 처리할 일: 미등록 문서 종류 수 (그 밖의 검수·실패 건수는 기존 /api/admin/stats 를 화면에서 같이 쓴다)
날짜는 모두 한국 시간 기준으로 센다.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from starter import db

KST = "Asia/Seoul"
RECENT_RESTORES = 6                                      # 최근 복원 기록 몇 건 보여 줄지

# audit.query_log.state → 화면 묶음 (05_audit.sql 의 state 값)
STATE_GROUP = {
    "answered": "답변", "search_only": "답변",          # 검색 결과로 답함 (LLM 없이 답한 것 포함)
    "clarify": "되묻기",                                # 조건을 좁혀 달라고 되물음
    "no_result": "찾지 못함",                           # 권한·조건 안에 문서가 없음
    "withheld": "보류", "error": "보류",                # 재검사·오류로 답을 내보내지 않음
}
STATE_ORDER = ["답변", "되묻기", "찾지 못함", "보류"]

# rag.role_master.role_group → 화면 이름 (02_metadata.sql)
GROUP_LABEL = {"customer": "고객", "staff": "직원", "related": "대리인·보호자", "unknown": "미확인"}
GROUP_ORDER = ["고객", "직원", "대리인·보호자", "미확인"]

# 답하지 못한 이유 (starter/clarify.py 의 CLR 번호와 같은 뜻). 그룹 A = 구체 안내, B = 통일 응답(사람·식별자 관련)
BLOCK_REASON = {
    "too_vague":    ("질문이 너무 막연함", "CLR-08", "A"),
    "ask_region":   ("지역 이름이 여러 곳에 겹침", "CLR-01", "A"),
    "ask_doc_type": ("문서 종류 후보가 여러 개", "CLR-10", "A"),
    "keyword":      ("질문 표현과 맞는 문서 없음", "CLR-07", "A"),
    "role":         ("역할 조건으로 못 찾음", "CLR-04", "A"),
    "region":       ("지역 조건으로 못 찾음", "CLR-05", "A"),
    "ask_person":   ("같은 이름이 여러 명", "CLR-02", "B"),
    "person":       ("그 사람 문서를 못 찾음", "CLR-03", "B"),
    "token":        ("식별자로 못 찾음", "CLR-06", "B"),
    "unknown":      ("원인 불명 0건", "", "B"),
    "withheld":     ("재검사로 답변 보류", "", "보류"),
    "_no_result":   ("권한 안에 맞는 문서 없음", "", "A"),
    "_withheld":    ("재검사로 답변 보류", "", "보류"),
    "_clarify":     ("되묻기 (원인 기록 없음)", "", "A"),
    "_error":       ("처리 중 오류", "", "보류"),
}


def make_router(admin_required, current_policy) -> APIRouter:
    """admin_required: 관리실 권한 확인 함수. current_policy: 지금 적용 중인 권한 정책을 돌려주는 함수."""
    router = APIRouter()

    @router.get("/api/admin/dashboard-summary")
    def dashboard_summary(user: dict = Depends(admin_required)):
        day = f"(created_at AT TIME ZONE '{KST}')::date"
        today = f"(now() AT TIME ZONE '{KST}')::date"
        out = {}
        with db.rag_conn() as conn, conn.cursor() as cur:
            # 오늘·어제 비교 (질의 수, 질문한 사람 수)
            cur.execute(f"""SELECT COUNT(*) FILTER (WHERE {day} = {today}),
                                   COUNT(*) FILTER (WHERE {day} = {today} - 1),
                                   COUNT(DISTINCT user_id) FILTER (WHERE {day} = {today}),
                                   COUNT(DISTINCT user_id) FILTER (WHERE {day} = {today} - 1)
                              FROM audit.query_log WHERE {day} >= {today} - 1""")
            q_t, q_y, u_t, u_y = (int(x) for x in cur.fetchone())
            # 원문 복원 (원문 보기 켜기 기록은 빼고 실제 복원만)
            cur.execute(f"""SELECT COUNT(*) FILTER (WHERE {day} = {today}),
                                   COUNT(*) FILTER (WHERE {day} = {today} - 1)
                              FROM audit.restore_log WHERE {day} >= {today} - 1 AND mode <> 'reveal'""")
            r_t, r_y = (int(x) for x in cur.fetchone())
            # 최근 14일 하루 질의 수 (앞 7일 = 지난주, 뒤 7일 = 이번 주)
            cur.execute(f"""SELECT d::date, EXTRACT(ISODOW FROM d)::int, COALESCE(c.n, 0)
                              FROM generate_series({today} - 13, {today}, interval '1 day') AS d
                              LEFT JOIN (SELECT {day} AS dd, COUNT(*) AS n FROM audit.query_log
                                          WHERE {day} >= {today} - 13 GROUP BY 1) c ON c.dd = d::date
                             ORDER BY 1""")
            days = [{"day": str(d), "dow": int(w), "count": int(n)} for d, w, n in cur.fetchall()]
            # 최근 7일 답변 결과
            cur.execute(f"""SELECT state, COUNT(*) FROM audit.query_log
                             WHERE {day} >= {today} - 6 GROUP BY state""")
            groups = {g: 0 for g in STATE_ORDER}
            for state, n in cur.fetchall():
                groups[STATE_GROUP.get(state, "보류")] += int(n)
            # 최근 원문 복원 (사유가 있는 관리실 복원 포함)
            cur.execute(f"""SELECT created_at AT TIME ZONE '{KST}', user_id, mode, label, reason, doc_id
                              FROM audit.restore_log WHERE mode <> 'reveal'
                             ORDER BY created_at DESC LIMIT %s""", (RECENT_RESTORES,))
            restores = cur.fetchall()
            # 미등록 문서 종류 (보류한 종류는 뺀다)
            cur.execute("SELECT DISTINCT doc_type FROM rag.chunks WHERE doc_type IS NOT NULL")
            types = [r[0] for r in cur.fetchall()]
            cur.execute("SELECT to_regclass('policy.doc_type_hold')")
            held = set()
            if cur.fetchone()[0] is not None:
                cur.execute("SELECT doc_type FROM policy.doc_type_hold")
                held = {r[0] for r in cur.fetchall()}
        with db.admin_conn() as conn, conn.cursor() as cur:   # 적재 문서 수 (처음 적재된 날 기준, 오늘·어제)
            cur.execute(f"""SELECT COUNT(*) FILTER (WHERE first_day = {today}),
                                   COUNT(*) FILTER (WHERE first_day = {today} - 1)
                              FROM (SELECT (MIN(created_at) AT TIME ZONE '{KST}')::date AS first_day
                                      FROM rag.chunks GROUP BY doc_id) x""")
            d_t, d_y = (int(x) for x in cur.fetchone())
        names = {}
        uids = sorted({r[1] for r in restores})
        if uids:                                                                 # 복원한 사람 이름 (관리실 화면은 보안 관리자 전용)
            with db.admin_conn() as conn, conn.cursor() as cur:
                cur.execute("SELECT user_id, user_name FROM policy.users WHERE user_id = ANY(%s)", (uids,))
                names = dict(cur.fetchall())
        out["person_desk"] = _desk_counts()                                    # 인물 정리가 필요한 이름 수
        policy = current_policy()
        out["compare"] = {"queries": [q_t, q_y], "users": [u_t, u_y], "restores": [r_t, r_y], "docs": [d_t, d_y]}
        out["days"] = days
        out["week_total"] = sum(d["count"] for d in days[7:])
        out["prev_week_total"] = sum(d["count"] for d in days[:7])
        out["results"] = [{"group": g, "count": groups[g]} for g in STATE_ORDER]
        out["recent_restores"] = [{"at": at.isoformat(timespec="minutes"), "user_id": uid,
                                   "user_name": names.get(uid), "mode": mode, "label": label,
                                   "reason": reason, "doc_id": doc_id}
                                  for at, uid, mode, label, reason, doc_id in restores]
        out["unregistered_types"] = sum(1 for t in types if not policy.is_registered(t) and t not in held)
        return out

    @router.get("/api/admin/person-stats")
    def person_stats(user: dict = Depends(admin_required)):
        """인물 사전 한눈에: 사람 수(같은 사람 묶음 기준)·역할 묶음·확정 여부·부서별. 이름 원문은 내보내지 않는다."""
        with db.vault_conn() as conn, conn.cursor() as cur:
            cur.execute("""SELECT COALESCE(reg_id, person_id) AS who, role, resolution_status,
                                  evidence->>'dept', doc_id
                             FROM vault.person_info""")
            rows = cur.fetchall()                                               # 인물 사전 전체 행 (토큰·이름 제외)
        with db.rag_conn() as conn, conn.cursor() as cur:
            cur.execute("SELECT role_code, role_group FROM rag.role_master")
            group_of = dict(cur.fetchall())                                     # 역할 코드 → 묶음 (customer/staff/related/unknown)
            cur.execute("SELECT doc_id, teams FROM rag.doc_meta")
            teams_of = {d: t or [] for d, t in cur.fetchall()}                  # 문서 → 담당 팀 코드
        with db.admin_conn() as conn, conn.cursor() as cur:
            cur.execute("SELECT team_cd, team_name FROM policy.teams")
            team_name = dict(cur.fetchall())                                    # 팀 코드 → 팀 이름
        people = {}                                                             # 같은 사람 묶음별로 모으기
        for who, role, status, dept, docs in rows:
            p = people.setdefault(who, {"roles": set(), "resolved": False, "depts": set(), "teams": set()})
            p["roles"].add(GROUP_LABEL.get(group_of.get(role or "", "unknown"), "미확인"))
            p["resolved"] |= status == "resolved"
            if dept:
                p["depts"].add(dept)
            for d in docs or []:
                p["teams"].update(team_name.get(t, t) for t in teams_of.get(d, []))
        roles = {g: 0 for g in GROUP_ORDER}
        by_dept, by_team, by_role_status = {}, {}, {g: [0, 0] for g in GROUP_ORDER}
        for p in people.values():
            g = next((g for g in GROUP_ORDER if g in p["roles"]), "미확인")      # 역할이 여럿이면 고객 > 직원 > 관계인 > 미확인 순
            roles[g] += 1
            by_role_status[g][0 if p["resolved"] else 1] += 1                   # [확정, 임시]
            for d in p["depts"] or {"부서 표기 없음"}:
                by_dept.setdefault(d, {g2: 0 for g2 in GROUP_ORDER})[g] += 1
            for t in p["teams"] or {"담당 팀 없음"}:
                by_team.setdefault(t, {g2: 0 for g2 in GROUP_ORDER})[g] += 1
        def rank(m):                                                            # 많은 순 정렬 + '없음'은 맨 뒤
            items = [{"name": k, "total": sum(v.values()), "by": v} for k, v in m.items()]
            return sorted(items, key=lambda x: (x["name"].endswith("없음"), -x["total"], x["name"]))
        resolved = sum(1 for p in people.values() if p["resolved"])
        return {"people": len(people), "rows": len(rows), "resolved": resolved, "pending": len(people) - resolved,
                "roles": [{"group": g, "count": roles[g], "resolved": by_role_status[g][0], "pending": by_role_status[g][1]}
                          for g in GROUP_ORDER],
                "by_dept": rank(by_dept), "by_team": rank(by_team), "desk": _desk_counts()}

    @router.get("/api/admin/restore-stats")
    def restore_stats(days: int = Query(30, ge=7, le=90), user: dict = Depends(admin_required)):
        """원문 복원 현황 (숫자만): 기간 비교·하루 추이·요일×시간·사람별·사유별·정보 종류별.
        '원문 보기 켜기'(mode=reveal)는 복원이 아니라 따로 센다. 업무 시간 = 평일 9~18시 (한국 시간)."""
        day = f"(created_at AT TIME ZONE '{KST}')::date"
        today = f"(now() AT TIME ZONE '{KST}')::date"
        local = f"(created_at AT TIME ZONE '{KST}')"
        with db.rag_conn() as conn, conn.cursor() as cur:
            cur.execute(f"""SELECT COUNT(*) FILTER (WHERE {day} > {today} - %(d)s AND mode <> 'reveal'),
                                   COUNT(*) FILTER (WHERE {day} <= {today} - %(d)s AND mode <> 'reveal'),
                                   COUNT(DISTINCT user_id) FILTER (WHERE {day} > {today} - %(d)s AND mode <> 'reveal'),
                                   COUNT(*) FILTER (WHERE {day} > {today} - %(d)s AND mode = 'reveal'),
                                   COUNT(*) FILTER (WHERE {day} > {today} - %(d)s AND mode <> 'reveal'
                                                    AND (EXTRACT(ISODOW FROM {local}) > 5
                                                         OR EXTRACT(HOUR FROM {local}) NOT BETWEEN 9 AND 17)),
                                   COUNT(*) FILTER (WHERE {day} > {today} - %(d)s AND mode <> 'reveal'
                                                    AND coalesce(btrim(reason), '') = '')
                              FROM audit.restore_log WHERE {day} > {today} - 2 * %(d)s""", {"d": days})
            now_n, prev_n, people, reveals, off_hours, no_reason = (int(x) for x in cur.fetchone())
            cur.execute(f"""SELECT d::date, COALESCE(c.full, 0), COALESCE(c.partial, 0)
                              FROM generate_series({today} - (%(d)s - 1), {today}, interval '1 day') AS d
                              LEFT JOIN (SELECT {day} AS dd, COUNT(*) FILTER (WHERE mode = 'full') AS full,
                                                COUNT(*) FILTER (WHERE mode = 'partial') AS partial
                                           FROM audit.restore_log WHERE {day} > {today} - %(d)s GROUP BY 1) c ON c.dd = d::date
                             ORDER BY 1""", {"d": days})
            by_day = [{"day": str(d), "full": int(f), "partial": int(p)} for d, f, p in cur.fetchall()]
            cur.execute(f"""SELECT EXTRACT(ISODOW FROM {local})::int, EXTRACT(HOUR FROM {local})::int, COUNT(*)
                              FROM audit.restore_log WHERE {day} > {today} - %(d)s AND mode <> 'reveal'
                             GROUP BY 1, 2""", {"d": days})
            heat = [[h, w, int(n)] for w, h, n in cur.fetchall()]              # [시, 요일(1=월), 건수]
            cur.execute(f"""SELECT user_id, COUNT(*) FILTER (WHERE mode = 'full'), COUNT(*) FILTER (WHERE mode = 'partial')
                              FROM audit.restore_log WHERE {day} > {today} - %(d)s AND mode <> 'reveal'
                             GROUP BY 1 ORDER BY COUNT(*) DESC, 1 LIMIT 8""", {"d": days})
            by_user = [{"user_id": u, "full": int(f), "partial": int(p)} for u, f, p in cur.fetchall()]
            cur.execute(f"""SELECT COALESCE(NULLIF(btrim(split_part(reason, ' - ', 1)), ''), '사유 없음 (챗봇 복원)'), COUNT(*)
                              FROM audit.restore_log WHERE {day} > {today} - %(d)s AND mode <> 'reveal'
                             GROUP BY 1 ORDER BY 2 DESC LIMIT 6""", {"d": days})
            by_reason = [{"reason": r, "count": int(n)} for r, n in cur.fetchall()]
            cur.execute(f"""SELECT label, COUNT(*) FROM audit.restore_log
                             WHERE {day} > {today} - %(d)s AND mode <> 'reveal' GROUP BY 1 ORDER BY 2 DESC""", {"d": days})
            by_label = [{"label": l, "count": int(n)} for l, n in cur.fetchall()]
        names = {}
        if by_user:                                                              # 사람 이름 (관리실은 보안 관리자 전용)
            with db.admin_conn() as conn, conn.cursor() as cur:
                cur.execute("SELECT user_id, user_name, access_level FROM policy.users WHERE user_id = ANY(%s)",
                            ([u["user_id"] for u in by_user],))
                names = {u: (n, lv) for u, n, lv in cur.fetchall()}
        for u in by_user:
            u["user_name"], u["level"] = names.get(u["user_id"], (None, None))
        return {"days": days, "total": now_n, "prev_total": prev_n, "people": people, "reveals": reveals,
                "off_hours": off_hours, "no_reason": no_reason, "by_day": by_day, "heat": heat,
                "by_user": by_user, "by_reason": by_reason, "by_label": by_label}

    @router.get("/api/admin/query-stats")
    def query_stats(days: int = Query(30, ge=7, le=90), user: dict = Depends(admin_required)):
        """질문이 어떻게 끝났는지 (숫자 + 가명 처리된 질문만): 결과 비율·막힌 이유·레벨별·되묻기 뒤 이어짐·응답 속도."""
        day = f"(created_at AT TIME ZONE '{KST}')::date"
        today = f"(now() AT TIME ZONE '{KST}')::date"
        cur_p = f"{day} > {today} - %(d)s"                                     # 이번 기간
        grp = """CASE WHEN state IN ('answered', 'search_only') THEN '답변' WHEN state = 'clarify' THEN '되묻기'
                      WHEN state = 'no_result' THEN '찾지 못함' ELSE '보류' END"""   # 화면 묶음
        why = """CASE WHEN clarify_code IS NOT NULL THEN clarify_code WHEN state = 'no_result' THEN '_no_result'
                      WHEN state = 'withheld' THEN '_withheld' WHEN state = 'clarify' THEN '_clarify' ELSE '_error' END"""  # 막힌 이유 열쇠
        P = {"d": days}
        with db.rag_conn() as conn, conn.cursor() as cur:
            cur.execute(f"""SELECT COUNT(*) FILTER (WHERE {cur_p}),
                                   COUNT(*) FILTER (WHERE {cur_p} AND state IN ('answered', 'search_only')),
                                   COUNT(*) FILTER (WHERE NOT ({cur_p})),
                                   COUNT(*) FILTER (WHERE NOT ({cur_p}) AND state IN ('answered', 'search_only')),
                                   COUNT(*) FILTER (WHERE {cur_p} AND recheck_action = 'masked'),
                                   COUNT(*) FILTER (WHERE {cur_p} AND recheck_action = 'blocked'),
                                   percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE {cur_p}),
                                   percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) FILTER (WHERE {cur_p})
                              FROM audit.query_log WHERE {day} > {today} - 2 * %(d)s""", P)
            total, answered, prev_total, prev_answered, masked, blocked, p50, p95 = cur.fetchone()
            cur.execute(f"""SELECT d::date, g.grp, COALESCE(c.n, 0)
                              FROM generate_series({today} - (%(d)s - 1), {today}, interval '1 day') AS d
                             CROSS JOIN unnest(ARRAY['답변', '되묻기', '찾지 못함', '보류']) AS g(grp)
                              LEFT JOIN (SELECT {day} AS dd, {grp} AS grp, COUNT(*) AS n FROM audit.query_log
                                          WHERE {cur_p} GROUP BY 1, 2) c ON c.dd = d::date AND c.grp = g.grp
                             ORDER BY 1""", P)
            by_day = {}
            for d, g, n in cur.fetchall():
                by_day.setdefault(str(d), {"day": str(d)})[g] = int(n)
            cur.execute(f"""SELECT {why}, COUNT(*) FILTER (WHERE {cur_p}), COUNT(*) FILTER (WHERE NOT ({cur_p}))
                              FROM audit.query_log
                             WHERE {day} > {today} - 2 * %(d)s AND state NOT IN ('answered', 'search_only')
                             GROUP BY 1""", P)
            reasons = []
            for code, n, prev in cur.fetchall():
                label, clr, group = BLOCK_REASON.get(code, (code, "", "B"))
                if n or prev:
                    reasons.append({"code": code, "label": label, "clr": clr, "group": group, "count": int(n), "prev": int(prev)})
            reasons.sort(key=lambda r: -r["count"])
            cur.execute(f"""SELECT level, {grp}, COUNT(*) FROM audit.query_log WHERE {cur_p} GROUP BY 1, 2""", P)
            by_level = {}
            for lv, g, n in cur.fetchall():
                by_level.setdefault(int(lv), {"level": int(lv), "답변": 0, "되묻기": 0, "찾지 못함": 0, "보류": 0})[g] = int(n)
            # 되묻기 → 다시 질문 → 답변까지 (follow_up_of 로 이어진 본인 질문)
            cur.execute(f"""SELECT COUNT(*) FILTER (WHERE q.state = 'clarify'),
                                   COUNT(DISTINCT f.follow_up_of),
                                   COUNT(DISTINCT f.follow_up_of) FILTER (WHERE f.state IN ('answered', 'search_only'))
                              FROM audit.query_log q
                              LEFT JOIN audit.query_log f ON f.follow_up_of = q.request_id
                             WHERE {cur_p.replace('created_at', 'q.created_at')} AND q.state = 'clarify'""", P)
            asked, followed, resolved = (int(x) for x in cur.fetchone())
            cur.execute(f"""SELECT created_at AT TIME ZONE '{KST}', user_id, level, masked_query, {why}
                              FROM audit.query_log WHERE {cur_p} AND state NOT IN ('answered', 'search_only')
                             ORDER BY created_at DESC LIMIT 8""", P)
            recent = [{"at": at.isoformat(timespec="minutes"), "user_id": u, "level": int(lv),
                       "query": (q or "")[:120], "reason": BLOCK_REASON.get(c, (c,))[0]}
                      for at, u, lv, q, c in cur.fetchall()]
        return {"days": days, "total": int(total), "answered": int(answered),
                "prev_total": int(prev_total), "prev_answered": int(prev_answered),
                "recheck_masked": int(masked), "recheck_blocked": int(blocked),
                "latency_p50": round(p50) if p50 is not None else None, "latency_p95": round(p95) if p95 is not None else None,
                "by_day": list(by_day.values()), "reasons": reasons,
                "by_level": [by_level[k] for k in sorted(by_level)],
                "follow": {"asked": asked, "followed": followed, "resolved": resolved}, "recent": recent}

    return router


def _desk_counts():
    """'인물 정리' 탭 기본 보기(헷갈리는 이름)와 같은 기준: 후보가 2명 이상이고 아직 정하지 않은 후보가 남은 이름."""
    with db.vault_conn() as conn, conn.cursor() as cur:
        cur.execute("""SELECT COUNT(*), COALESCE(SUM(open_rows), 0), COALESCE(SUM(candidates), 0) FROM (
                         SELECT COUNT(DISTINCT COALESCE(reg_id, person_id)) AS candidates,
                                COUNT(*) FILTER (WHERE reg_id IS NULL)       AS open_rows
                           FROM vault.person_info GROUP BY token) x
                        WHERE candidates > 1 AND open_rows > 0""")
        names, open_rows, cands = (int(x) for x in cur.fetchone())
    return {"names": names, "open_rows": open_rows, "candidates": cands}
