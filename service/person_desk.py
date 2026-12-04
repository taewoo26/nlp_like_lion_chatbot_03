"""관리실 '인물 정리' 탭 API (로컬 실험 브랜치 HTW-person-review).

헷갈리는 이름(후보가 여럿이거나 확정되지 않은 이름)을 가나다순으로 모아 보고,
문서에 나온 식별자(전화·주민번호·계좌 등)를 '이 후보의 것'으로 지정하면
같은 식별자가 들어 있는 다른 문서의 같은 이름까지 한 사람으로 이어 준다.

  GET  /api/admin/person-desk/names            헷갈리는 이름 목록 (가나다순)
  GET  /api/admin/person-desk/name?token=      한 이름의 후보 카드 + 관련 문서 + 문서별 식별자
  POST /api/admin/person-desk/attach-preview   식별자를 후보에게 붙이면 어떤 문서가 이어지는지 (DB 쓰기 없음)
  POST /api/admin/person-desk/attach           실제로 붙이기 (vault.person_info · rag.look_up · 감사 로그)
  POST /api/admin/person-desk/confirm          별개 인물로 확정 / merge 후보 합치기 / confirm-bulk 한 번에 확정
  POST /api/admin/person-desk/undo             마지막 작업 되돌리기 (서버 메모리에 남긴 이전 상태로)
  GET  /api/admin/person-desk/history          관리자가 내린 결정 중 지금 적용 중인 것 (정리 기록 탭)
  POST /api/admin/person-desk/history/cancel   결정 하나(또는 일괄 확정 한 묶음)를 그 결정 전 상태로 되돌린다

원칙
- 이 API 는 토큰만 돌려준다. 원문(이름 말고 번호·주소 등)은 화면이 기존 /api/admin/restore-doc-tokens 로
  문서마다 복원하고, 그때 사유와 함께 audit.restore_log 에 남는다 (2차 인증 + 사유가 있어야 탭이 열린다).
- 이름 목록은 기존 '인물 검수' 탭과 같은 수준(vault.token_map.normalized 의 이름)만 보여 준다.
- 붙이기는 기존 병합(/api/admin/persons/merge)과 같은 테이블·같은 감사 로그(audit.person_merge_log)를 쓴다.
- 주민등록번호처럼 사람마다 하나뿐인 식별자가 이미 다른 값으로 붙어 있는 후보는 잇지 않는다 (충돌).
- 기존 규칙을 바꾸지 않고 '추가'만 한다:
  · reg 생성 사유는 기존 값 reason.method='manual'(합치기는 'merge'), 어떤 작업인지는 reason.action 에 더 적는다.
  · not_same_as 는 기존처럼 양쪽 행 모두에 적고 값은 'manual'(관리자 판정)이다.
  · 결정 기록은 evidence.manual 키 하나에 더한다. 취소용 이전 상태(prev)는 한 단계만 둔다.
  · 감사 로그는 기존 병합 로그(person_merge_log)·분리 로그(person_split_log)에 실제 reg_id 로 남긴다.
  · 아무도 안 쓰게 된 reg 는 기존 '분리'·'해결 취소'처럼 지운다.
"""
import json
import re
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from starter.person_resolve import CLUE_LABELS            # 인물 행 info_label 에 넣을 수 있는 라벨 (적재 검사와 같은 기준)

_LABEL_RE = re.compile(r"^<([A-Z_]+)_[0-9a-f]+>$")        # 토큰 → 라벨
UNIQUE_LABELS = {"RESIDENT_REGISTRATION_NUMBER"}          # 사람마다 하나뿐인 식별자 (다르면 다른 사람)
_LAST = {}                                                # 사용자별 마지막 결정 번호 ('되돌리기' 버튼용, 서버 재시작 시 사라짐)


def _label(token):
    """'<PHONE_NUMBER_ab12>' → 'PHONE_NUMBER'."""
    m = _LABEL_RE.match(token or "")
    return m.group(1) if m else ""


def _key(row):
    """같은 사람 묶음의 열쇠: 확정 연결(reg_id)이 있으면 그것, 없으면 행 자신."""
    return row["reg_id"] or row["person_id"]


def _load_name_rows(cur, token):
    """한 이름 토큰의 모든 행 (vault.person_info)."""
    cur.execute("""SELECT person_id, reg_id, token, role, COALESCE(info_label, '{}'), evidence,
                          doc_id, resolution_status
                     FROM vault.person_info WHERE token = %s ORDER BY created_at, person_id""", (token,))
    cols = ("person_id", "reg_id", "token", "role", "info_label", "evidence", "doc_ids", "status")
    return [dict(zip(cols, r)) for r in cur.fetchall()]


def _doc_chunks(cur, doc_ids):
    """문서별 가명 본문·토큰 (rag.chunks)."""
    cur.execute("""SELECT doc_id, doc_type, chunk_idx, chunk_id, masked_text, tokens
                     FROM rag.chunks WHERE doc_id = ANY(%s) ORDER BY doc_id, chunk_idx""", (list(doc_ids),))
    out = {}
    for doc_id, doc_type, idx, chunk_id, text, toks in cur.fetchall():
        d = out.setdefault(doc_id, {"doc_id": doc_id, "doc_type": doc_type or "미지정",
                                    "text": [], "tokens": set(), "chunk_ids": []})
        d["text"].append(text or "")
        d["tokens"].update(toks or [])
        d["chunk_ids"].append(chunk_id)
    for d in out.values():
        d["text"] = "\n".join(d["text"])
    return out


def _first_pos(text, token):
    """문서 본문에서 토큰이 처음 나오는 위치 (없으면 맨 뒤로)."""
    i = text.find(token)
    return i if i >= 0 else 10 ** 9


def _owners_in_docs(cur, doc_ids):
    """문서 안의 식별자 토큰 → 그 토큰을 자기 단서로 가진 행들 (이름이 달라도). {doc_id: {token: [(person_id, name_token)]}}"""
    cur.execute("""SELECT person_id, token, doc_id, COALESCE(info_label, '{}')
                     FROM vault.person_info WHERE doc_id && %s""", (list(doc_ids),))
    out = {}
    for pid, name_tok, docs, info in cur.fetchall():
        for d in docs:
            for t in info:
                out.setdefault(d, {}).setdefault(t, []).append((pid, name_tok))
    return out


def _evidence_brief(ev):
    ev = ev or {}
    return {"level": ev.get("level"), "rule": ev.get("rule"), "dept": ev.get("dept"),
            "not_same_as": ev.get("not_same_as") or {}, "manual": ev.get("manual")}


def _plan(cur_vault, cur_rag, name_token, ident, target_key, origin_doc):
    """붙이기 계획을 계산한다 (DB 쓰기 없음). attach-preview 와 attach 가 같이 쓴다."""
    rows = _load_name_rows(cur_vault, name_token)
    if not rows:
        raise HTTPException(status_code=404, detail="이름을 찾을 수 없습니다.")
    keys = {_key(r) for r in rows}
    if target_key not in keys:
        raise HTTPException(status_code=400, detail="대상 후보가 이 이름에 없습니다.")
    label = _label(ident)
    if not label or label == "PERSON":
        raise HTTPException(status_code=400, detail="이름이 아닌 식별자 토큰만 붙일 수 있습니다.")
    if label.lower() not in CLUE_LABELS:                  # 주소처럼 여러 사람이 같이 쓸 수 있는 값은 사람 단서가 아니다
        raise HTTPException(status_code=400, detail="주소는 사람을 구분하는 단서로 쓰지 않아서 붙일 수 없어요. "
                                                    "전화·주민번호·계좌·카드·이메일만 붙일 수 있어요.")
    all_docs = sorted({d for r in rows for d in r["doc_ids"]})
    docs = _doc_chunks(cur_rag, all_docs)
    if origin_doc not in docs or ident not in docs[origin_doc]["tokens"]:
        raise HTTPException(status_code=400, detail="그 문서에 해당 식별자가 없습니다.")

    by_key = {}
    for r in rows:
        by_key.setdefault(_key(r), []).append(r)

    def uniq_values(key):                                 # 후보 묶음이 가진 '하나뿐인 식별자' 값들
        return {t for r in by_key[key] for t in r["info_label"] if _label(t) in UNIQUE_LABELS}

    target_unique = uniq_values(target_key)
    if label in UNIQUE_LABELS and target_unique and ident not in target_unique:
        raise HTTPException(status_code=409, detail="대상 후보에게 이미 다른 주민등록번호가 붙어 있습니다.")

    owners = _owners_in_docs(cur_vault, [d for d in all_docs if ident in docs.get(d, {}).get("tokens", ())])
    link_pids, attach_pids, doc_states = set(), set(), []
    for doc_id in all_docs:
        in_doc = [r for r in rows if doc_id in r["doc_ids"]]
        state = {"doc_id": doc_id, "doc_type": docs.get(doc_id, {}).get("doc_type", ""),
                 "before": sorted({_key(r) for r in in_doc}), "state": "unchanged", "why": ""}
        if all(_key(r) == target_key for r in in_doc):
            state["state"] = "already"                    # 이미 이 후보의 문서
        if doc_id in docs and ident in docs[doc_id]["tokens"]:
            mine = [r for r in in_doc if ident in r["info_label"]]          # 이 식별자를 이미 자기 단서로 가진 같은 이름 행
            others = [o for o in owners.get(doc_id, {}).get(ident, ()) if o[1] != name_token]   # 다른 이름이 주인인 경우
            if doc_id == origin_doc and len(in_doc) > 1:  # 고른 문서에 같은 이름이 여럿이면
                pick = [r for r in in_doc if _key(r) == target_key] or mine
            elif len(in_doc) == 1:
                pick = in_doc
            else:
                pick = mine                               # 한 문서의 동명이인: 이미 그 번호를 가진 행만
            if others and not mine:
                state.update(state="other_owner", why="이 문서에서는 다른 인물의 식별자로 귀속돼 있어요")
            elif len(pick) != 1:
                state.update(state="ambiguous", why="같은 문서에 같은 이름이 여럿이라 누구 것인지 정할 수 없어요")
            else:
                r = pick[0]
                k = _key(r)
                clash = uniq_values(k) - {ident}
                if k != target_key and target_unique and clash and not (clash & target_unique):
                    state.update(state="conflict", why="두 후보의 주민등록번호가 서로 달라요")
                elif label in UNIQUE_LABELS and clash:
                    state.update(state="conflict", why="이 후보에게 이미 다른 주민등록번호가 있어요")
                else:
                    if k != target_key:
                        link_pids.update(x["person_id"] for x in by_key[k])   # 그 후보 묶음 전체를 대상에 잇는다
                        state["state"] = "new"
                    else:                                 # 이미 대상 후보의 행이면 식별자만 더하는지 본다
                        state["state"] = "already" if ident in r["info_label"] else "new"
                        if state["state"] == "new":
                            state["why"] = "대상 후보의 행에 이 식별자를 더해요"
                    if ident not in r["info_label"]:
                        attach_pids.add(r["person_id"])   # 이 행의 단서에 식별자를 더한다
                    warn = [v for v in (r["evidence"] or {}).get("not_same_as", {}).values() if v]
                    if warn and k != target_key:
                        state["why"] = "규칙상 다른 사람(" + ", ".join(sorted(set(warn))) + ")으로 봤던 후보예요. 관리자 판단으로 잇습니다"
        doc_states.append(state)
    # 대상 후보 묶음에 새로 들어오는 문서 (식별자가 없지만 묶음째 이어지는 문서)
    for s in doc_states:
        if s["state"] == "unchanged" and any(r["person_id"] in link_pids for r in rows if s["doc_id"] in r["doc_ids"]):
            s.update(state="new", why=s["why"] or "같은 후보 묶음이라 함께 이어져요")
    after = len([s for s in doc_states if s["state"] in ("already", "new")])
    return {"rows": rows, "label": label, "link_pids": sorted(link_pids), "attach_pids": sorted(attach_pids),
            "docs": doc_states, "summary": {"total": len(doc_states), "target_after": after,
                                            "new": len([s for s in doc_states if s["state"] == "new"]),
                                            "blocked": len([s for s in doc_states if s["state"] in ("conflict", "ambiguous", "other_owner")])}}


def _similar_names(items):
    """이름이 다른 이름의 앞·뒤에 1~2글자만 붙거나 빠진 경우를 찾는다 (하늘↔진하늘, 임세온↔임세온건).
    이런 이름은 같은 사람일 수 있어서 '한 번에 확정'에서 빼고 사람이 직접 보게 한다."""
    by_name = {}
    for i in items:
        by_name.setdefault(i["name"], []).append(i["token"])
    names = [n for n in by_name if n and len(n) >= 2]           # 한 글자 이름은 비교하지 않는다
    out = {}
    for a in names:
        for b in names:
            if a == b or not (1 <= len(b) - len(a) <= 2):       # b 가 a 보다 1~2글자 길 때만
                continue
            if b.startswith(a) or b.endswith(a):                # a 가 b 의 앞이나 뒤에 그대로 들어 있으면
                for t in by_name[a]:
                    out.setdefault(t, []).append(b)
                for t in by_name[b]:
                    out.setdefault(t, []).append(a)
    return {t: sorted(set(v)) for t, v in out.items()}


class _BulkConfirmBody(BaseModel):
    name_tokens: list[str]                                # 한 번에 확정할 이름들 (후보 1명인 이름만)
    note: str | None = None


class _AttachBody(BaseModel):
    name_token: str
    identifier: str
    target_key: str
    origin_doc: str
    note: str | None = None                               # 메모 (비어 있으면 null 로 와도 된다)


class _MergeBody(BaseModel):
    name_token: str
    keys: list[str]                                       # 합칠 후보 열쇠 (reg_id 또는 person_id)
    note: str | None = None                               # 합치는 사유 (필수, 감사 기록)


class _ConfirmBody(BaseModel):
    name_token: str
    key: str                                              # 별개 인물로 확정할 후보
    note: str | None = None


def make_router(admin_required):
    """app.py 의 admin_reveal_required(보안 관리자 + 관리실 원문 보기 켜짐)를 받아 라우터를 만든다 (순환 import 방지).
    이름 원문을 보여 주는 화면이라 원문 보기가 꺼져 있으면 모든 API 가 403 이다."""
    from starter import clarify, db

    router = APIRouter()

    @router.get("/api/admin/person-desk/names")
    def desk_names(view: str = Query("ambiguous"), user: dict = Depends(admin_required)):
        """이름별 묶음. view: ambiguous(후보 2명 이상이고 아직 정할 후보가 남음) / open(정할 후보가 남은 이름 전부) / all."""
        with db.vault_conn() as conn, conn.cursor() as cur:
            cur.execute("""
                SELECT p.token, t.normalized,
                       COUNT(*)                                           AS rows,
                       COUNT(DISTINCT COALESCE(p.reg_id, p.person_id))    AS candidates,
                       COUNT(DISTINCT d)                                  AS docs,
                       COUNT(DISTINCT p.person_id) FILTER (WHERE p.reg_id IS NULL) AS open_rows
                  FROM vault.person_info p
                  LEFT JOIN vault.token_map t ON t.token = p.token
                  CROSS JOIN LATERAL unnest(p.doc_id) AS d
                 GROUP BY p.token, t.normalized""")
            items = [{"token": tok, "name": name or tok, "rows": rows, "candidates": cand,
                      "docs": docs, "open_rows": open_rows}
                     for tok, name, rows, cand, docs, open_rows in cur.fetchall()]
        sims = _similar_names(items)                      # 성 없는 이름·끝 글자 붙은 이름 등 헷갈리기 쉬운 이름
        for i in items:
            i["similar"] = sims.get(i["token"], [])
            i["bulk_ok"] = i["candidates"] == 1 and i["open_rows"] > 0 and not i["similar"]   # 한 번에 확정해도 되는 이름
        if view == "ambiguous":                           # 같은 이름이 여럿인데 아직 정하지 않은 후보가 남은 이름
            items = [i for i in items if i["candidates"] > 1 and i["open_rows"] > 0]
        elif view == "open":                              # 정하지 않은 후보가 남은 이름 전부 (후보 1명 포함)
            items = [i for i in items if i["open_rows"] > 0]
        items.sort(key=lambda i: (i["name"], i["token"]))             # 가나다순 (한글 코드 순서 = 가나다)
        return {"items": items, "total": len(items)}

    @router.get("/api/admin/person-desk/name")
    def desk_name(token: str = Query(...), user: dict = Depends(admin_required)):
        """한 이름: 후보 카드(사람 묶음별 식별자) + 관련 문서(가명 본문·식별자·주인)."""
        with db.vault_conn() as vconn, vconn.cursor() as vcur:
            rows = _load_name_rows(vcur, token)
            if not rows:
                raise HTTPException(status_code=404, detail="이름을 찾을 수 없습니다.")
            vcur.execute("SELECT normalized FROM vault.token_map WHERE token = %s", (token,))
            name = (vcur.fetchone() or [token])[0]
            all_docs = sorted({d for r in rows for d in r["doc_ids"]})
            owners = _owners_in_docs(vcur, all_docs)
            vcur.execute("""SELECT person_id, reg_id, token, role, doc_id, COALESCE(info_label, '{}') FROM vault.person_info
                             WHERE doc_id && %s AND token <> %s ORDER BY created_at, person_id""", (all_docs, token))   # 같은 문서에 나온 다른 이름의 사람들
            others = vcur.fetchall()
            owner_names = {t for o in owners.values() for lst in o.values() for _, t in lst} | {o[2] for o in others}
            vcur.execute("SELECT token, normalized FROM vault.token_map WHERE token = ANY(%s)", (list(owner_names),))
            names = dict(vcur.fetchall())
        with db.rag_conn() as rconn, rconn.cursor() as rcur:
            docs = _doc_chunks(rcur, all_docs)

        cards = {}
        for r in rows:
            c = cards.setdefault(_key(r), {"key": _key(r), "reg_id": r["reg_id"], "person_ids": [], "roles": set(),
                                          "depts": set(), "docs": set(), "identifiers": set(), "rules": set(),
                                          "status": set()})
            c["person_ids"].append(r["person_id"])
            c["roles"].add(r["role"] or "unknown")
            ev = _evidence_brief(r["evidence"])
            if ev["dept"]:
                c["depts"].add(ev["dept"])
            if ev["rule"]:
                c["rules"].add(f'{ev["level"]}/{ev["rule"]}')
            c["docs"].update(r["doc_ids"])
            c["identifiers"].update(r["info_label"])
            c["status"].add(r["status"])
            if (r["evidence"] or {}).get("manual"):
                c["manual"] = (r["evidence"] or {})["manual"].get("action")   # 관리자가 정한 후보 표시
        card_list = sorted(cards.values(), key=lambda c: (min(c["docs"]), c["key"]))
        letters = {}
        for i, c in enumerate(card_list):                 # 화면용 이름표: 후보 A, B, C …
            letters[c["key"]] = chr(ord("A") + i) if i < 26 else str(i + 1)
        out_cards = [{"key": c["key"], "letter": letters[c["key"]], "reg_id": c["reg_id"],
                      "person_ids": c["person_ids"], "roles": sorted(c["roles"]), "depts": sorted(c["depts"]),
                      "docs": sorted(c["docs"]), "rules": sorted(c["rules"]), "status": sorted(c["status"]),
                      "manual": c.get("manual"),
                      "identifiers": [{"token": t, "label": _label(t),
                                       "doc_id": next((d for d in sorted(c["docs"]) if t in docs.get(d, {}).get("tokens", ())), None)}
                                      for t in sorted(c["identifiers"])]}
                     for c in card_list]

        out_docs = []
        for i, doc_id in enumerate(all_docs, 1):
            d = docs.get(doc_id)
            if not d:
                continue
            in_doc = [r for r in rows if doc_id in r["doc_ids"]]
            idents = []
            for t in sorted(d["tokens"], key=lambda t: (_first_pos(d["text"], t), t)):   # 문서에 나오는 순서대로
                lab = _label(t)
                if not lab or lab == "PERSON":
                    continue
                own = owners.get(doc_id, {}).get(t, [])
                same = sorted({letters[_key(r)] for r in in_doc if t in r["info_label"]})
                other = sorted({names.get(nt, "다른 인물") for _, nt in own if nt != token})
                idents.append({"token": t, "label": lab, "owner_letters": same, "other_owners": other,
                               "clue": lab.lower() in CLUE_LABELS})   # False 면 참고용 (주소 등, 붙이기 불가)
            people = []                                   # 이 문서의 다른 사람 (식별자 주인 후보), 문서에 나오는 순서
            for pid, reg, tok, role, ds, info in others:
                if doc_id not in ds:
                    continue
                phone = next((t for t in info if _label(t) == "PHONE_NUMBER"), None)   # 토큰만 넘긴다 (끝자리는 화면이 복원 후 계산)
                people.append({"name_token": tok, "name": names.get(tok, "이름 미상"), "key": reg or pid,
                               "role": role or "unknown", "phone": phone, "pos": _first_pos(d["text"], tok)})
            people.sort(key=lambda p: p["pos"])
            seen = {}
            for p in people:                              # 같은 문서에 같은 이름이 둘 이상이면 ①② 로 구분
                seen[p["name"]] = seen.get(p["name"], 0) + 1
                p["nth"] = seen[p["name"]]
            for p in people:
                p["dup"] = seen[p["name"]] > 1
            out_docs.append({"no": i, "doc_id": doc_id, "doc_type": d["doc_type"], "text": d["text"], "people": people,
                             "person_tokens": sorted(t for t in d["tokens"] if _label(t) == "PERSON"),
                             "rows": [{"person_id": r["person_id"], "letter": letters[_key(r)], "role": r["role"] or "unknown",
                                       "evidence": _evidence_brief(r["evidence"])} for r in in_doc],
                             "identifiers": idents})
        return {"token": token, "name": name, "cards": out_cards, "docs": out_docs,
                "undo": bool(_LAST.get(user["user_id"]))}

    @router.post("/api/admin/person-desk/attach-preview")
    def desk_preview(body: _AttachBody, user: dict = Depends(admin_required)):
        with db.vault_conn() as vconn, vconn.cursor() as vcur, db.rag_conn() as rconn, rconn.cursor() as rcur:
            plan = _plan(vcur, rcur, body.name_token, body.identifier, body.target_key, body.origin_doc)
        return {k: plan[k] for k in ("label", "docs", "summary", "link_pids", "attach_pids")}

    def _with_reg_members(vcur, rows, touched):
        """이어지는 후보가 확정 연결(reg_id) 묶음이면, 그 묶음의 다른 이름 행(예: 성 없는 '하늘')도 같이 옮긴다."""
        regs = {rows[p]["reg_id"] for p in touched if rows[p]["reg_id"]}
        if regs:
            vcur.execute("""SELECT person_id, reg_id, token, role, COALESCE(info_label, '{}'), evidence, doc_id,
                                   resolution_status FROM vault.person_info
                             WHERE reg_id = ANY(%s) AND NOT (person_id = ANY(%s))""", (list(regs), touched))
            cols = ("person_id", "reg_id", "token", "role", "info_label", "evidence", "doc_ids", "status")
            for r in vcur.fetchall():
                rows[r[0]] = dict(zip(cols, r))
                touched.append(r[0])
        return touched

    def _nsa(ev):
        return dict((ev or {}).get("not_same_as") or {})

    def _load_rows(vcur, pids):
        """person_id 목록의 지금 상태 (reg·상태·단서·근거)."""
        if not pids:
            return {}
        vcur.execute("""SELECT person_id, reg_id, resolution_status, COALESCE(info_label, '{}'), evidence
                          FROM vault.person_info WHERE person_id = ANY(%s)""", (list(pids),))
        return {pid: {"person_id": pid, "reg_id": reg, "status": st, "info_label": list(info), "evidence": ev or {}}
                for pid, reg, st, info, ev in vcur.fetchall()}

    def _key_version(rcur):
        """지금 쓰는 HMAC 키 번호 (policy.key_state, 키 교체 기능). 표가 없는 예전 DB 면 1."""
        rcur.execute("SELECT to_regclass('policy.key_state')")
        if rcur.fetchone()[0] is None:
            return 1
        rcur.execute("SELECT version FROM policy.key_state WHERE status = 'active'")
        row = rcur.fetchone()
        return row[0] if row else 1

    def _write(vconn, vcur, rconn, rcur, user, rows, touched, target_rows, manual, log_note,
               attach_pids=(), identifier=None, extra=(), apart_pids=()):
        """같은 사람으로 묶어 저장한다 (붙이기·합치기·별개 확정이 함께 쓴다). 기존 규칙을 그대로 따른다:
        - reg 생성 사유(reason.method)는 기존 값 'manual'(합치기는 'merge')을 쓰고, 어떤 작업인지는 action 에 더 적는다.
        - not_same_as 는 기존처럼 '양쪽 행 모두'에 적는다 (값 'manual' = 관리자 판정).
        - 결정 기록은 evidence.manual 하나에만 더한다. 취소용 이전 상태(prev)는 한 단계만 둔다 (겹쳐 쌓지 않음).
        순서: vault 확정 → look_up·감사 로그. look_up 이 실패하면 vault 를 되돌린다."""
        key_now = _key_version(rcur)                     # 지금 키 번호 (이전 상태와 함께 저장)
        touched = list(dict.fromkeys(touched))
        reg_id = next((r["reg_id"] for r in target_rows if r["reg_id"]), None)
        members = set(touched)                            # 결정 뒤 같은 reg 가 될 행 전부
        if reg_id:
            vcur.execute("SELECT person_id FROM vault.person_info WHERE reg_id = %s", (reg_id,))
            members |= {x for x, in vcur.fetchall()}
        partners = [x for x in apart_pids if x not in members]           # '다른 사람'으로 적을 상대 행
        cur_rows = _load_rows(vcur, members | set(partners))             # DB 의 지금 상태 (근거 포함)
        for pid in members:                               # 규칙이 '다른 사람'이라고 판정한 행끼리는 합치지 않는다
            bad = [x for x, code in _nsa(cur_rows[pid]["evidence"]).items() if x in members and code != "manual"]
            if bad:
                raise HTTPException(status_code=409, detail=f"규칙이 서로 다른 사람으로 판정한 행이 섞여 있어 합칠 수 없어요 ({pid} ↔ {bad[0]}).")
        changed = sorted(members | set(partners))
        snapshot = {pid: {"reg_id": cur_rows[pid]["reg_id"], "status": cur_rows[pid]["status"],
                          "info_label": cur_rows[pid]["info_label"], "evidence": cur_rows[pid]["evidence"]} for pid in changed}
        rcur.execute("SELECT chunk_id, person_id, reg_id, clues FROM rag.look_up WHERE person_id = ANY(%s)", (touched,))
        prev_lookup = {}
        for chunk_id, pid, reg, clues in rcur.fetchall():
            prev_lookup.setdefault(pid, []).append([chunk_id, reg, list(clues or [])])
        manual.setdefault("id", str(uuid.uuid4()))      # 결정 하나를 가리키는 번호 (정리 기록·취소용)
        new_reg = None
        if not reg_id:                                    # 대상이 아직 확정 연결이 없으면 새로 만든다 (기존 '해결'·'병합'과 같은 모양)
            reg_id = new_reg = f"reg_{uuid.uuid4()}"
            vcur.execute("INSERT INTO vault.person_registry (reg_id, reason) VALUES (%s, %s::jsonb)",
                         (reg_id, json.dumps({"method": "merge" if manual["action"] == "merge" else "manual",
                                              "reviewer": user["user_id"], "action": manual["action"]})))
        record = dict(manual, partners=partners, new_reg=new_reg)       # 이 결정의 기록 (취소 때 씀)
        for pid in changed:
            r = cur_rows[pid]
            ev = dict(r["evidence"])
            nsa = _nsa(ev)
            if pid in members:
                for x in members:                         # 같은 사람이 된 행끼리는 관리자 '다른 사람' 표시를 지운다 (양쪽 다)
                    if nsa.get(x) == "manual":
                        del nsa[x]
                for x in partners:                        # 같은 이름의 다른 후보와는 '다른 사람' (양쪽 다)
                    nsa.setdefault(x, "manual")
            else:                                         # 상대 행: 반대쪽 표시만 더한다 (확정 상태는 그대로)
                for x in touched:
                    nsa.setdefault(x, "manual")
            if nsa:
                ev["not_same_as"] = nsa
            else:
                ev.pop("not_same_as", None)
            if pid in touched:
                old = ev.get("manual")
                prev_ev = dict(r["evidence"])
                if isinstance(old, dict):                 # 이전 결정 기록은 남기되 그 안의 prev 는 버린다 (한 단계만)
                    prev_ev["manual"] = {k: v for k, v in old.items() if k != "prev"}
                ev["manual"] = dict(record, prev={"reg_id": r["reg_id"], "status": r["status"],
                                                  "info_label": r["info_label"], "evidence": prev_ev,
                                                  "look_up": prev_lookup.get(pid, []),
                                                  "key_version": key_now})   # 이 토큰들을 만든 키 번호 (키 교체 뒤엔 되살리지 않음)
                info = list(r["info_label"])
                if pid in attach_pids and identifier and identifier not in info:
                    info.append(identifier)               # 이 행의 단서에 식별자를 더한다
                vcur.execute("""UPDATE vault.person_info SET reg_id = %s, resolution_status = 'resolved',
                                       info_label = %s, evidence = %s::jsonb WHERE person_id = %s""",
                             (reg_id, info, json.dumps(ev, ensure_ascii=False), pid))
            else:
                vcur.execute("UPDATE vault.person_info SET evidence = %s::jsonb WHERE person_id = %s",
                             (json.dumps(ev, ensure_ascii=False), pid))
        vconn.commit()                                    # vault 먼저 확정: look_up.reg_id 가 새 reg_id 를 참조하므로
        try:
            rcur.execute("UPDATE rag.look_up SET reg_id = %s WHERE person_id = ANY(%s)", (reg_id, touched))
            if attach_pids and extra:
                rcur.execute("""UPDATE rag.look_up SET clues = ARRAY(SELECT DISTINCT unnest(clues || %s::text[]))
                                 WHERE person_id = ANY(%s)""", (list(extra), list(attach_pids)))
            rcur.execute("""INSERT INTO audit.person_merge_log (reviewer, target_reg_id, target_person_id, source_person_ids, note)
                            VALUES (%s, %s, %s, %s, %s)""",
                         (user["user_id"], reg_id, target_rows[0]["person_id"], touched, log_note))   # 기존 병합과 같은 감사 로그
            rconn.commit()
        except Exception as exc:                          # 검색 쪽 쓰기가 실패하면 vault 를 방금 전 상태로 되돌린다
            rconn.rollback()
            for pid, v in snapshot.items():
                vcur.execute("""UPDATE vault.person_info SET reg_id = %s, resolution_status = %s, info_label = %s,
                                       evidence = %s::jsonb WHERE person_id = %s""",
                             (v["reg_id"], v["status"], v["info_label"], json.dumps(v["evidence"], ensure_ascii=False), pid))
            if new_reg:
                vcur.execute("DELETE FROM vault.person_registry WHERE reg_id = %s", (new_reg,))
            vconn.commit()
            raise HTTPException(status_code=500, detail=f"검색 색인 갱신 실패로 되돌렸어요: {type(exc).__name__}: {str(exc)[:160]}")
        _LAST[user["user_id"]] = {"decision_id": manual["id"]}          # '되돌리기' 버튼용 (마지막 결정)
        return reg_id, manual["id"]

    @router.post("/api/admin/person-desk/attach")
    def desk_attach(body: _AttachBody, user: dict = Depends(admin_required)):
        now = datetime.now(timezone.utc).isoformat()
        with db.vault_conn() as vconn, vconn.cursor() as vcur, db.rag_conn() as rconn, rconn.cursor() as rcur:
            plan = _plan(vcur, rcur, body.name_token, body.identifier, body.target_key, body.origin_doc)
            if not plan["link_pids"] and not plan["attach_pids"]:
                raise HTTPException(status_code=400, detail="바뀌는 문서가 없습니다.")
            rows = {r["person_id"]: r for r in plan["rows"]}
            target_rows = [r for r in plan["rows"] if _key(r) == body.target_key]
            touched = sorted(set(plan["link_pids"]) | set(plan["attach_pids"]) | {r["person_id"] for r in target_rows})
            touched = _with_reg_members(vcur, rows, touched)
            extra = [body.identifier]                     # 검색 쪽 단서 토큰 (전화면 끝자리 토큰도)
            if plan["label"] == "PHONE_NUMBER":
                vcur.execute("SELECT normalized FROM vault.token_map WHERE token = %s", (body.identifier,))
                digits = "".join(ch for ch in str((vcur.fetchone() or [""])[0]) if ch.isdigit())
                if len(digits) >= 4:
                    extra.append(clarify.phone_tail_token(digits[-4:]))
            manual = {"action": "attach", "by": user["user_id"], "at": now, "identifier": body.identifier,
                      "label": plan["label"], "origin_doc": body.origin_doc, "note": body.note}
            reg_id, _ = _write(vconn, vcur, rconn, rcur, user, rows, touched, target_rows, manual,
                            f"인물 정리: 식별자 붙이기 {plan['label']} {body.identifier} ({body.origin_doc})"
                            + (f" - {body.note}" if body.note else ""),
                            attach_pids=plan["attach_pids"], identifier=body.identifier, extra=extra)
        return {"ok": True, "reg_id": reg_id, "summary": plan["summary"], "touched": len(touched)}

    @router.post("/api/admin/person-desk/merge")
    def desk_merge(body: _MergeBody, user: dict = Depends(admin_required)):
        """식별자 근거 없이 관리자 판단으로 후보 여러 명을 한 사람으로 합친다 (사유 필수)."""
        if len(set(body.keys)) < 2:
            raise HTTPException(status_code=400, detail="합칠 후보를 2명 이상 고르세요.")
        if not (body.note or "").strip():
            raise HTTPException(status_code=400, detail="합치는 사유를 적어 주세요 (감사 기록에 남아요).")
        now = datetime.now(timezone.utc).isoformat()
        with db.vault_conn() as vconn, vconn.cursor() as vcur, db.rag_conn() as rconn, rconn.cursor() as rcur:
            name_rows = _load_name_rows(vcur, body.name_token)
            keys = {_key(r) for r in name_rows}
            if not set(body.keys) <= keys:
                raise HTTPException(status_code=400, detail="이 이름에 없는 후보가 있습니다.")
            sel = [r for r in name_rows if _key(r) in body.keys]
            uniq = {t for r in sel for t in r["info_label"] if _label(t) in UNIQUE_LABELS}
            if len(uniq) > 1:                             # 주민번호가 서로 다른 후보는 합치지 않는다
                raise HTTPException(status_code=409, detail="주민등록번호가 서로 다른 후보는 합칠 수 없어요.")
            target_key = next((k for k in body.keys if k.startswith("reg_")), body.keys[0])   # 이미 확정 연결이 있으면 그쪽으로
            rows = {r["person_id"]: r for r in name_rows}
            target_rows = [r for r in sel if _key(r) == target_key]
            touched = _with_reg_members(vcur, rows, sorted(r["person_id"] for r in sel))
            manual = {"action": "merge", "by": user["user_id"], "at": now, "keys": list(body.keys), "note": body.note}
            apart = [r["person_id"] for r in name_rows if _key(r) not in body.keys]   # 합치지 않은 같은 이름 후보
            reg_id, _ = _write(vconn, vcur, rconn, rcur, user, rows, touched, target_rows, manual,
                               f"인물 정리: 후보 합치기 {len(body.keys)}명 - {body.note}", apart_pids=apart)
        return {"ok": True, "reg_id": reg_id, "touched": len(touched)}

    @router.post("/api/admin/person-desk/confirm")
    def desk_confirm(body: _ConfirmBody, user: dict = Depends(admin_required)):
        """이 후보는 같은 이름의 다른 후보와 '별개 인물'로 확정한다 (확정 연결 reg_id 를 만들어 정리 끝으로 표시)."""
        now = datetime.now(timezone.utc).isoformat()
        with db.vault_conn() as vconn, vconn.cursor() as vcur, db.rag_conn() as rconn, rconn.cursor() as rcur:
            name_rows = _load_name_rows(vcur, body.name_token)
            sel = [r for r in name_rows if _key(r) == body.key]
            if not sel:
                raise HTTPException(status_code=400, detail="이 이름에 없는 후보입니다.")
            if all(r["reg_id"] for r in sel):
                raise HTTPException(status_code=400, detail="이미 확정된 후보예요.")
            rows = {r["person_id"]: r for r in name_rows}
            manual = {"action": "confirm", "by": user["user_id"], "at": now, "note": body.note}
            apart = [r["person_id"] for r in name_rows if _key(r) != body.key]          # 같은 이름의 나머지 후보
            reg_id, _ = _write(vconn, vcur, rconn, rcur, user, rows, [r["person_id"] for r in sel], sel, manual,
                               "인물 정리: 별개 인물로 확정" + (f" - {body.note}" if body.note else ""),
                               apart_pids=apart)
        return {"ok": True, "reg_id": reg_id}

    @router.post("/api/admin/person-desk/confirm-bulk")
    def desk_confirm_bulk(body: _BulkConfirmBody, user: dict = Depends(admin_required)):
        """후보가 1명뿐인 이름 여러 개를 한 번에 '확정 인물'로 넣는다.
        서버에서 다시 검사한다: 후보가 2명 이상이거나, 비슷한 이름이 있거나, 이미 확정된 이름은 건너뛴다."""
        tokens = list(dict.fromkeys(body.name_tokens))    # 중복 제거 (순서 유지)
        if not tokens:
            raise HTTPException(status_code=400, detail="확정할 이름을 고르세요.")
        if len(tokens) > 500:
            raise HTTPException(status_code=400, detail="한 번에 500개까지만 확정할 수 있어요.")
        now = datetime.now(timezone.utc).isoformat()
        listed = {i["token"]: i for i in desk_names(view="all", user=user)["items"]}   # 화면과 같은 기준으로 다시 계산
        done, skipped = [], []
        batch = str(uuid.uuid4())                         # 이번 일괄 확정 묶음 번호
        with db.vault_conn() as vconn, vconn.cursor() as vcur, db.rag_conn() as rconn, rconn.cursor() as rcur:
            for tok in tokens:
                item = listed.get(tok)
                if not item or not item["bulk_ok"]:       # 화면에서 바뀌었거나 조건이 안 맞으면 건너뜀
                    why = ("이름 없음" if not item else "비슷한 이름 있음" if item["similar"]
                           else "후보 2명 이상" if item["candidates"] > 1 else "이미 확정됨")
                    skipped.append({"token": tok, "name": (item or {}).get("name", tok), "why": why})
                    continue
                name_rows = _load_name_rows(vcur, tok)
                sel = [r for r in name_rows if not r["reg_id"]]   # 후보 1명 = 아직 확정 안 된 그 한 사람
                rows = {r["person_id"]: r for r in name_rows}
                manual = {"action": "confirm_bulk", "by": user["user_id"], "at": now, "note": body.note, "batch": batch}
                try:
                    _write(vconn, vcur, rconn, rcur, user, rows, [r["person_id"] for r in sel], sel, manual,
                           "인물 정리: 한 번에 확정" + (f" - {body.note}" if body.note else ""))
                except HTTPException as exc:              # 한 이름이 실패해도 나머지는 계속 (실패한 것은 이미 되돌려짐)
                    skipped.append({"token": tok, "name": item["name"], "why": str(exc.detail)[:80]})
                    continue
                done.append(item["name"])
        if done:
            _LAST[user["user_id"]] = {"batch": batch}     # '되돌리기' 한 번으로 이번 일괄 확정 전체를 되돌린다
        return {"ok": True, "done": len(done), "skipped": skipped}

    @router.post("/api/admin/person-desk/undo")
    def desk_undo(user: dict = Depends(admin_required)):
        """마지막 결정(일괄 확정이면 그 묶음 전체)을 취소한다. '정리 기록'의 결정 취소와 같은 동작."""
        last = _LAST.pop(user["user_id"], None)
        if not last:
            raise HTTPException(status_code=400, detail="되돌릴 작업이 없습니다.")
        return _cancel(user, decision_id=last.get("decision_id"), batch=last.get("batch"), note="마지막 작업 되돌리기")

    @router.get("/api/admin/person-desk/history")
    def desk_history(user: dict = Depends(admin_required)):
        """지금 적용 중인 관리자 결정 목록 (최신순). 같은 결정으로 바뀐 행들을 하나로 묶는다."""
        with db.vault_conn() as conn, conn.cursor() as cur:
            cur.execute("""SELECT p.person_id, p.token, t.normalized, p.role, p.doc_id, p.reg_id, p.evidence->'manual'
                             FROM vault.person_info p LEFT JOIN vault.token_map t ON t.token = p.token
                            WHERE p.evidence ? 'manual'""")
            found = cur.fetchall()
        groups = {}
        for pid, tok, name, role, docs, reg, m in found:
            m = m or {}
            gid = m.get("id") or f'{m.get("at")}|{m.get("action")}|{m.get("by")}'   # 예전 결정은 시각으로 묶는다
            g = groups.setdefault(gid, {"id": gid, "action": m.get("action"), "at": m.get("at"), "by": m.get("by"),
                                        "note": m.get("note"), "batch": m.get("batch"), "label": m.get("label"),
                                        "origin_doc": m.get("origin_doc"), "reg_id": reg, "names": {},
                                        "rows": 0, "docs": set(), "can_restore": True})
            g["names"][tok] = name or tok
            g["rows"] += 1
            g["docs"].update(docs or [])
            if "prev" not in m:                           # 이전 상태를 저장하기 전에 내린 결정
                g["can_restore"] = False
        items = [dict(g, names=[{"token": t, "name": n} for t, n in sorted(g["names"].items(), key=lambda x: x[1])],
                      docs=sorted(g["docs"])) for g in groups.values()]
        items.sort(key=lambda g: g["at"] or "", reverse=True)
        return {"items": items, "total": len(items)}

    class _CancelBody(BaseModel):
        decision_id: str | None = None                    # 결정 하나
        batch: str | None = None                          # 또는 일괄 확정 한 묶음 전체
        note: str | None = None

    @router.post("/api/admin/person-desk/history/cancel")
    def desk_history_cancel(body: _CancelBody, user: dict = Depends(admin_required)):
        if not body.decision_id and not body.batch:
            raise HTTPException(status_code=400, detail="취소할 결정을 고르세요.")
        _LAST.pop(user["user_id"], None)                  # 되돌리기 버튼이 가리키던 결정과 어긋나지 않게 비운다
        return _cancel(user, decision_id=body.decision_id, batch=body.batch, note=body.note)

    def _cancel(user, decision_id=None, batch=None, note=None):
        """결정을 그 결정 바로 전 상태로 되돌린다. 이전 상태가 없는 예전 결정은 '미정'으로 푼다.
        not_same_as 는 되돌린 뒤 양쪽이 맞도록 다시 맞춘다. 아무도 안 쓰게 된 reg 는 기존 '분리'처럼 지운다.
        감사 로그는 기존 분리 로그(audit.person_split_log)에 실제 reg_id 로 남긴다."""
        with db.vault_conn() as vconn, vconn.cursor() as vcur, db.rag_conn() as rconn, rconn.cursor() as rcur:
            vcur.execute("""SELECT person_id, reg_id, COALESCE(info_label, '{}'), evidence FROM vault.person_info
                             WHERE evidence ? 'manual'""")
            rows = []
            for pid, reg, info, ev in vcur.fetchall():
                m = ev.get("manual") or {}
                gid = m.get("id") or f'{m.get("at")}|{m.get("action")}|{m.get("by")}'
                if (batch and m.get("batch") == batch) or (decision_id and gid == decision_id):
                    rows.append((pid, reg, list(info), ev, m))
            if not rows:
                raise HTTPException(status_code=404, detail="이미 취소됐거나 다른 결정으로 바뀐 기록이에요. 새로 고침 해 보세요.")
            vcur.execute("SELECT reg_id FROM vault.person_registry")
            regs = {r[0] for r in vcur.fetchall()}
            pids = [r[0] for r in rows]
            old_regs = {r[1] for r in rows if r[1]}
            plans = {}
            key_now = _key_version(rcur)                  # 지금 키 번호
            for pid, reg, info, ev, m in rows:
                prev = m.get("prev")
                if prev and prev.get("key_version", 1) != key_now:
                    prev = None                           # 그 사이 키가 교체됨: 저장된 옛 토큰은 되살리지 않고 '미정'으로
                if prev:                                  # 저장된 이전 상태로
                    p_reg = prev["reg_id"] if prev["reg_id"] in regs else None
                    status = prev["status"] if (p_reg or prev["status"] != "resolved") else "unresolved"
                    plans[pid] = (p_reg, status, prev["info_label"], dict(prev["evidence"] or {}), prev.get("look_up"))
                else:                                     # 예전 결정: 관리자 표시만 걷어내고 '미정'으로
                    ev2 = {k: v for k, v in ev.items() if k not in ("manual", "method")}
                    if m.get("action") == "attach" and m.get("identifier") in info:
                        info = [t for t in info if t != m.get("identifier")]
                    plans[pid] = (None, "unresolved", info, ev2, None)
            # not_same_as 양쪽 맞추기: 되돌린 행의 'manual' 표시를 기준으로 상대 행을 고친다
            partners = set()
            for pid, (_, _, _, ev, _) in plans.items():
                partners |= {x for x, c in _nsa(ev).items() if c == "manual"}
            vcur.execute("""SELECT person_id FROM vault.person_info
                             WHERE evidence->'not_same_as' ?| %s""", (pids,))   # 되돌리는 행을 가리키는 상대
            partners |= {x for x, in vcur.fetchall()}
            partners -= set(pids)
            others = _load_rows(vcur, partners)
            other_ev = {}
            for x, r in others.items():
                ev = dict(r["evidence"]); nsa = _nsa(ev); changed = False
                for pid, (_, _, _, pev, _) in plans.items():
                    want = _nsa(pev).get(x) == "manual"
                    if want and nsa.get(pid) is None:
                        nsa[pid] = "manual"; changed = True        # 남은(이전) 결정의 '다른 사람' 표시는 반대쪽도 있어야 한다
                    elif not want and nsa.get(pid) == "manual":
                        del nsa[pid]; changed = True               # 취소한 결정이 적은 반대쪽 표시는 지운다
                if changed:
                    if nsa:
                        ev["not_same_as"] = nsa
                    else:
                        ev.pop("not_same_as", None)
                    other_ev[x] = ev
            rcur.execute("UPDATE rag.look_up SET reg_id = NULL WHERE person_id = ANY(%s)", (pids,))
            rconn.commit()                                # 검색 쪽 참조를 먼저 끊는다 (reg 삭제·변경 대비)
            for pid, (p_reg, status, info, ev, _) in plans.items():
                vcur.execute("""UPDATE vault.person_info SET reg_id = %s, resolution_status = %s, info_label = %s,
                                       evidence = %s::jsonb WHERE person_id = %s""",
                             (p_reg, status, info, json.dumps(ev, ensure_ascii=False), pid))
            for x, ev in other_ev.items():
                vcur.execute("UPDATE vault.person_info SET evidence = %s::jsonb WHERE person_id = %s",
                             (json.dumps(ev, ensure_ascii=False), x))
            vconn.commit()
            for pid, (p_reg, _, _, _, lk) in plans.items():
                if lk:                                    # 검색 쪽도 결정 전 그대로
                    for chunk_id, reg, clues in lk:
                        rcur.execute("UPDATE rag.look_up SET reg_id = %s, clues = %s WHERE chunk_id = %s AND person_id = %s",
                                     (reg if reg in regs else None, clues, chunk_id, pid))
                else:
                    rcur.execute("UPDATE rag.look_up SET reg_id = %s WHERE person_id = %s", (p_reg, pid))
            for reg in sorted(old_regs):                  # 기존 '분리'와 같은 감사 로그 (실제 reg_id)
                rcur.execute("""INSERT INTO audit.person_split_log (reviewer, source_reg_id, detach_person_ids, note)
                                VALUES (%s, %s, %s, %s)""",
                             (user["user_id"], reg, [p for p in pids if plans[p][0] != reg],
                              "인물 정리: 결정 취소" + (f" - {note}" if note else "")))
            rconn.commit()
            for reg in old_regs:                          # 아무도 안 쓰게 된 reg_id 는 지운다 (기존 분리·해결 취소와 같음)
                vcur.execute("SELECT 1 FROM vault.person_info WHERE reg_id = %s LIMIT 1", (reg,))
                if vcur.fetchone():
                    continue
                rcur.execute("SELECT 1 FROM rag.look_up WHERE reg_id = %s LIMIT 1", (reg,))
                if rcur.fetchone():
                    continue
                vcur.execute("DELETE FROM vault.person_registry WHERE reg_id = %s", (reg,))
            vconn.commit()
        return {"ok": True, "restored": len(plans), "exact": all(m.get("prev") for *_, m in rows)}

    return router
