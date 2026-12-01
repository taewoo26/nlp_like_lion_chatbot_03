"""HMAC 키 교체 전후 비교용 기준값 (T3 수집, T16 비교). DB는 읽기만 합니다.

    # 수집 (교체 전 / 교체 후에 같은 명령)
    python -m tools.rekey_baseline --out outputs/rekey/baseline_before.json

    # 비교 (검색 결과 파일은 starter.run_queries 출력, 선택)
    python -m tools.rekey_baseline --compare outputs/rekey/baseline_before.json outputs/rekey/baseline_after.json ^
        --runs outputs/rekey/run_before.jsonl outputs/rekey/run_after.jsonl

토큰 값은 키가 바뀌면 달라지므로, 토큰을 '가리키는 값'으로 바꿔 저장합니다.
  - 같은 라벨 안에서 정규화 값을 정렬한 순번:  <PERSON_ab12…> → PERSON#17
  - 전화번호 끝자리 토큰은 끝자리 4자리 순번:  <PHONE_TAIL_…> → PHONE_TAIL#3
원문·정규화 값·그 해시는 파일에 남기지 않습니다(순번만). 교체 전후에 문서가 추가·삭제되면 순번이 밀리므로
그 사이에는 적재하지 않습니다(비교 결과가 '값 집합 다름'으로 알려 줍니다).
"""
import argparse
import hashlib
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import psycopg

from starter import config, db, pii_pipeline
from starter.pii_pipeline import embedding_text

TOKEN_RE = re.compile(r"<([A-Z][A-Z_]*)_[0-9a-f]{8,}>")


def sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


# ---------------------------------------------------------------- 수집
class Canon:
    """토큰 → 가리키는 값의 순번. 원문을 밖으로 내보내지 않는다."""

    def __init__(self, token_rows):
        by_label = defaultdict(set)
        for _, label, normalized in token_rows:
            by_label[label].add(normalized)
        order = {label: {v: i for i, v in enumerate(sorted(vals))} for label, vals in by_label.items()}
        self.map = {tok: f"{label.upper()}#{order[label][norm]}" for tok, label, norm in token_rows}
        self.value_counts = {label.upper(): len(v) for label, v in sorted(by_label.items())}
        # 전화번호 끝자리 토큰: 지금 키(.env HMAC_KEY)로 다시 만들어 대응시킨다
        from starter.clarify import phone_tail_token
        tails = sorted({"".join(c for c in norm if c.isdigit())[-4:]
                        for _, label, norm in token_rows
                        if label == "phone_number" and sum(c.isdigit() for c in norm) >= 4})
        for i, last4 in enumerate(tails):
            self.map[phone_tail_token(last4)] = f"PHONE_TAIL#{i}"
        self.value_counts["PHONE_TAIL"] = len(tails)
        self.unmapped = defaultdict(int)

    def __call__(self, token):
        if token is None:
            return None
        hit = self.map.get(token)
        if hit is None:
            m = TOKEN_RE.fullmatch(token)
            label = m.group(1) if m else "?"
            self.unmapped[label] += 1
            return f"UNMAPPED:{label}"
        return hit

    def text(self, masked):
        """본문의 토큰을 순번으로 바꾼 사본의 해시 + 토큰 순서."""
        seq = [self(m.group(0)) for m in TOKEN_RE.finditer(masked or "")]
        skeleton = TOKEN_RE.sub(lambda m: f"<{self(m.group(0))}>", masked or "")
        return seq, sha(skeleton)


def collect(conn):
    cur = conn.cursor()
    cur.execute("SELECT token, label, normalized FROM vault.token_map")
    canon = Canon(cur.fetchall())

    chunks = {}
    cur.execute("SELECT chunk_id, doc_id, masked_text, tokens, persons, embedding::text FROM rag.chunks")
    for chunk_id, doc_id, masked, tokens, persons, vec in cur.fetchall():
        seq, skeleton = canon.text(masked)
        chunks[chunk_id] = {
            "doc_id": doc_id,
            "token_seq": seq,                                   # 본문 속 토큰 순서 (가리키는 값)
            "skeleton_sha": skeleton,                           # 토큰을 뺀 본문 전체가 같은지
            "tokens": sorted(canon(t) for t in tokens or []),
            "persons": [[canon(p.get("token")), p.get("role"), p.get("mention"), p.get("source"),
                         p.get("rule_id")] for p in persons or []],
            "embedding_text_sha": sha(embedding_text(masked or "")),   # 임베딩 입력이 같은지
            "vector_sha": sha(vec),                             # 저장된 벡터가 그대로인지
        }

    persons = {}
    cur.execute("""SELECT person_id, reg_id, token, role, info_label, evidence, doc_id, resolution_status
                     FROM vault.person_info""")
    for pid, reg, token, role, info, ev, docs, status in cur.fetchall():
        ev = ev or {}
        persons[pid] = {"reg_id": reg, "token": canon(token), "role": role, "status": status,
                        "doc_id": sorted(docs or []), "info_label": sorted(canon(t) for t in info or []),
                        "evidence_clues": [[canon(c.get("token")), c.get("span")] for c in ev.get("clues") or []],
                        "not_same_as": ev.get("not_same_as") or {}, "mid_matched": ev.get("mid_matched") or {}}

    cur.execute("SELECT reg_id, reason FROM vault.person_registry")
    registry = {reg: sha(json.dumps(reason, sort_keys=True, ensure_ascii=False)) for reg, reason in cur.fetchall()}

    look_up = {}
    cur.execute("SELECT chunk_id, person_id, token, reg_id, role, clues FROM rag.look_up")
    for chunk_id, pid, token, reg, role, clues in cur.fetchall():
        look_up[f"{chunk_id}|{pid}"] = {"token": canon(token), "reg_id": reg, "role": role,
                                        "clues": sorted(canon(t) for t in clues or [])}

    doc_meta = {}
    cur.execute("SELECT doc_id, doc_type, teams, owner_token, owner_emp_id, status, rule_id FROM rag.doc_meta")
    for doc_id, doc_type, teams, owner, emp, status, rule in cur.fetchall():
        doc_meta[doc_id] = {"doc_type": doc_type, "teams": sorted(teams or []), "owner": canon(owner),
                            "owner_emp_id": emp, "status": status, "rule_id": rule}

    return {
        "key_fingerprint": pii_pipeline.key_fingerprint(),     # 지금 쓰는 번호의 키 (main 에서 정함)
        "value_counts": canon.value_counts,                    # 라벨별 서로 다른 값 수
        "unmapped": dict(canon.unmapped),                      # token_map 에 없는 토큰 (0이어야 정상)
        "sections": {"chunks": chunks, "persons": persons, "registry": registry,
                     "look_up": look_up, "doc_meta": doc_meta},
    }


# ---------------------------------------------------------------- 비교
def compare_sections(a, b, show=5):
    ok = True
    print(f"키 fingerprint: {a['key_fingerprint']} → {b['key_fingerprint']}"
          f"{'  (같음: 키가 바뀌지 않음)' if a['key_fingerprint'] == b['key_fingerprint'] else ''}")
    if a["value_counts"] != b["value_counts"]:
        ok = False
        print(f"  ✗ 값 집합 다름 (사이에 적재·삭제가 있었는지 확인): {a['value_counts']} → {b['value_counts']}")
    for side, data in (("전", a), ("후", b)):
        if data["unmapped"]:
            ok = False
            print(f"  ✗ 교체 {side} token_map 에 없는 토큰: {data['unmapped']}")
    print(f"\n{'항목':10} {'전':>6} {'후':>6} {'없어짐':>6} {'새로':>6} {'달라짐':>6}")
    for name in a["sections"]:
        x, y = a["sections"][name], b["sections"].get(name, {})
        gone, new = sorted(set(x) - set(y)), sorted(set(y) - set(x))
        changed = sorted(k for k in set(x) & set(y) if x[k] != y[k])
        print(f"{name:10} {len(x):>6} {len(y):>6} {len(gone):>6} {len(new):>6} {len(changed):>6}")
        for k in (gone + new + changed)[:show]:
            fields = [f for f in (x.get(k) or {}) if isinstance(x.get(k), dict) and x[k].get(f) != (y.get(k) or {}).get(f)]
            print(f"{'':12}예: {k} {fields if fields else ''}")
        ok = ok and not (gone or new or changed)
    return ok


def tie_groups(ranked, ndigits=9):
    """점수가 같은 문서끼리는 순서를 따지지 않는다 → [(점수, {doc_id…}), …]"""
    groups = []
    for r in ranked:
        s = round(r["score"], ndigits) if r.get("score") is not None else None
        if groups and groups[-1][0] == s:
            groups[-1][1].add(r["doc_id"])
        else:
            groups.append((s, {r["doc_id"]}))
    return [(s, sorted(d)) for s, d in groups]


def compare_runs(path_a, path_b, show=5):
    def load(p):
        rows = {}
        for line in Path(p).read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                if "ranked" not in r:
                    raise SystemExit(f"{p}: 'ranked' 가 없습니다. 수정된 starter.run_queries 로 다시 만드세요.")
                rows[r["qid"]] = r
        return rows
    a, b = load(path_a), load(path_b)
    diff_rank, diff_score, diff_tokens = [], [], []
    for qid in sorted(set(a) | set(b)):
        x, y = a.get(qid), b.get(qid)
        if not x or not y:
            diff_rank.append(qid)
            continue
        gx, gy = tie_groups(x["ranked"]), tie_groups(y["ranked"])
        if [d for _, d in gx] != [d for _, d in gy]:
            diff_rank.append(qid)
        elif [s for s, _ in gx] != [s for s, _ in gy]:
            diff_score.append(qid)
        if len(x.get("query_tokens") or []) != len(y.get("query_tokens") or []):
            diff_tokens.append(qid)
    total = len(set(a) | set(b))
    print(f"\n검색 결과: 질의 {total}개 · 순위 다름 {len(diff_rank)} · 순위 같고 점수 다름 {len(diff_score)} "
          f"· 질의 토큰 수 다름 {len(diff_tokens)}")
    for name, ids in (("순위 다름", diff_rank), ("점수 다름", diff_score), ("질의 토큰 수 다름", diff_tokens)):
        if ids:
            print(f"  {name}: {', '.join(ids[:show])}{' …' if len(ids) > show else ''}")
    return not (diff_rank or diff_score or diff_tokens)


def main(argv=None):
    ap = argparse.ArgumentParser(description="HMAC 키 교체 전후 기준값 수집·비교 (DB 읽기 전용)")
    ap.add_argument("--out", help="수집 결과 JSON 경로 (예: outputs/rekey/baseline_before.json)")
    ap.add_argument("--compare", nargs=2, metavar=("BEFORE", "AFTER"), help="두 수집 결과 비교")
    ap.add_argument("--runs", nargs=2, metavar=("RUN_BEFORE", "RUN_AFTER"), help="run_queries 결과 비교 (선택)")
    a = ap.parse_args(argv)

    if a.compare:
        before, after = (json.loads(Path(p).read_text(encoding="utf-8")) for p in a.compare)
        ok = compare_sections(before, after)
        if a.runs:
            ok = compare_runs(*a.runs) and ok
        print("\n결과:", "모두 같음 (정상)" if ok else "차이 있음 (위 항목 확인)")
        sys.exit(0 if ok else 1)
    if not a.out:
        ap.error("--out 또는 --compare 를 지정하세요")

    with psycopg.connect(config._SUPERUSER_DSN, connect_timeout=5) as conn:
        conn.read_only = True
        with conn.cursor() as cur:                     # 끝자리 토큰을 지금 쓰는 번호의 키로 다시 만들기 위해
            pii_pipeline.activate_key(db.active_key_version(cur))
        data = collect(conn)
        conn.rollback()
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    s = data["sections"]
    print(f"청크 {len(s['chunks'])} · 인물 후보 {len(s['persons'])} · 확정 인물 {len(s['registry'])} "
          f"· 검색 연결 {len(s['look_up'])} · 문서 메타 {len(s['doc_meta'])}")
    print(f"값 수: {data['value_counts']}")
    print(f"token_map 에 없는 토큰: {data['unmapped'] or '없음'}")
    print(f"저장: {out}")


if __name__ == "__main__":
    main()
