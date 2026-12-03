"""키 교체(재키잉) 0단계 T2: 실제 DB에서 가명 토큰이 들어 있는 칸을 전수 조사한다.

읽기 전용입니다(세션을 read only 로 엽니다). 토큰 값·원문은 출력하지 않고
칸별 건수, 라벨 종류, JSON 안의 위치(경로 모양)만 남깁니다.

    python -m tools.scan_token_columns
    python -m tools.scan_token_columns --out outputs/rekey/token_columns.json

접속: 관리자 계정(POSTGRES_USER). rag·vault·audit·policy 를 모두 읽어야 하기 때문입니다.
결과: 화면 표 + JSON 파일(기본 outputs/rekey/token_columns.json, Git 제외 폴더).
설계 문서(HMAC 키 교체 설계안)의 영향 범위 표와 비교해
  - 설계에 없는데 토큰이 나온 칸 (빠뜨린 치환 대상 후보)
  - 설계에 있는데 토큰이 안 나온 칸 (DB에 없거나 아직 비어 있음)
을 따로 보여 줍니다.
"""
import argparse
import json
import re
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import psycopg
from psycopg import sql

from starter import config

# 토큰 모양: <LABEL_hex>. 라벨은 대문자·밑줄(PHONE_TAIL 처럼 밑줄 포함), hex 는 8자리 이상.
# restore_log CHECK(<[A-Z_]+_[0-9a-f]+>)보다 조금 좁게 잡아 일반 문장 속 <...> 오탐을 줄인다.
TOKEN_RE = re.compile(r"<([A-Z][A-Z_]*)_[0-9a-f]{8,}>")
PG_TOKEN = r"<[A-Z][A-Z_]*_[0-9a-f]{8,}>"
PG_TOKEN_GROUPS = r"<(([A-Z][A-Z_]*)_[0-9a-f]{8,})>"     # m[1] 토큰 전체, m[2] 라벨

# 설계 문서 '영향 범위' 표 + 감사 로그에 있는 것으로 알려진 칸 (코드 기준 초안)
EXPECTED = {
    "vault.token_map.token": "치환 (PK)",
    "rag.chunks.masked_text": "치환",
    "rag.chunks.tokens": "치환",
    "rag.chunks.persons": "치환 (persons[].token)",
    "vault.person_info.token": "치환",
    "vault.person_info.info_label": "치환",
    "vault.person_info.evidence": "치환 (evidence.clues[].token)",
    "rag.look_up.token": "치환 (FK → token_map)",
    "rag.look_up.clues": "치환 (+PHONE_TAIL 재계산)",
    "rag.doc_meta.owner_token": "치환",
    "audit.query_log.query_tokens": "유지 (감사 로그)",
    "audit.query_log.masked_query": "유지 (감사 로그)",
    "audit.restore_log.token": "유지 (감사 로그)",
}

SKIP_SCHEMAS = ("pg_catalog", "information_schema", "pg_toast")


def superuser_dsn():
    return config._SUPERUSER_DSN


def json_paths(value, path="$", out=None):
    """JSON 값 안에서 토큰이 들어 있는 위치를 경로 모양으로 모은다.
    배열 칸은 [], 인물 ID(tmp_/reg_)나 토큰처럼 값마다 달라지는 키는 {id}/{token} 으로 묶는다."""
    if out is None:
        out = Counter()
    if isinstance(value, dict):
        for k, v in value.items():
            if TOKEN_RE.fullmatch(str(k)):
                key = "{token}"
                out[f"{path}.{key}(key)"] += 1
            elif str(k).startswith(("tmp_", "reg_")):
                key = "{id}"
            else:
                key = str(k)
            json_paths(v, f"{path}.{key}", out)
    elif isinstance(value, list):
        for v in value:
            json_paths(v, f"{path}[]", out)
    elif isinstance(value, str) and TOKEN_RE.search(value):
        out[path] += 1
    return out


def list_columns(cur):
    cur.execute("""
        SELECT c.table_schema, c.table_name, c.column_name, c.data_type, c.udt_name
          FROM information_schema.columns c
          JOIN information_schema.tables t
            ON t.table_schema = c.table_schema AND t.table_name = c.table_name
         WHERE t.table_type = 'BASE TABLE'
           AND c.table_schema <> ALL(%s)
           AND (c.data_type IN ('text', 'character varying', 'json', 'jsonb')
                OR (c.data_type = 'ARRAY' AND c.udt_name IN ('_text', '_varchar')))
         ORDER BY 1, 2, 3""", (list(SKIP_SCHEMAS),))
    return cur.fetchall()


def list_constraints(cur):
    """칸별 제약 (PK / FK→대상 / UNIQUE). 치환 순서(FK)를 정할 때 쓴다."""
    cur.execute("""
        SELECT n.nspname, cl.relname, a.attname, con.contype,
               fn.nspname || '.' || fcl.relname
          FROM pg_constraint con
          JOIN pg_class cl      ON cl.oid = con.conrelid
          JOIN pg_namespace n   ON n.oid = cl.relnamespace
          JOIN pg_attribute a   ON a.attrelid = cl.oid AND a.attnum = ANY(con.conkey)
          LEFT JOIN pg_class fcl     ON fcl.oid = con.confrelid
          LEFT JOIN pg_namespace fn  ON fn.oid = fcl.relnamespace
         WHERE con.contype IN ('p', 'f', 'u')
           AND n.nspname <> ALL(%s)""", (list(SKIP_SCHEMAS),))
    out = {}
    names = {"p": "PK", "u": "UNIQUE", "f": "FK"}
    for schema, table, col, ctype, target in cur.fetchall():
        label = names[ctype] + (f"→{target}" if ctype == "f" and target else "")
        out.setdefault(f"{schema}.{table}.{col}", []).append(label)
    return out


def scan_column(cur, schema, table, column, data_type):
    tbl = sql.Identifier(schema, table)
    col = sql.Identifier(column)
    cur.execute(sql.SQL("SELECT count(*), count(*) FILTER (WHERE {c}::text ~ %s) FROM {t}")
                .format(c=col, t=tbl), (PG_TOKEN,))
    total, hit = cur.fetchone()
    row = {"rows": total, "rows_with_token": hit, "labels": {}, "json_paths": {}}
    if not hit:
        return row
    cur.execute(sql.SQL("""
        SELECT m[2] AS label, count(*) AS occurrences, count(DISTINCT m[1]) AS distinct_tokens
          FROM {t}, regexp_matches({c}::text, %s, 'g') AS m
         GROUP BY 1 ORDER BY 1""").format(c=col, t=tbl), (PG_TOKEN_GROUPS,))
    row["labels"] = {label: {"occurrences": occ, "distinct": dist} for label, occ, dist in cur.fetchall()}
    if data_type in ("json", "jsonb"):
        cur.execute(sql.SQL("SELECT {c}::text FROM {t} WHERE {c}::text ~ %s").format(c=col, t=tbl),
                    (PG_TOKEN,))
        paths = Counter()
        for (text,) in cur:
            json_paths(json.loads(text), out=paths)
        row["json_paths"] = dict(sorted(paths.items()))
    return row


def main(argv=None):
    ap = argparse.ArgumentParser(description="DB 전체에서 가명 토큰이 들어 있는 칸을 찾는다 (읽기 전용)")
    ap.add_argument("--out", default="outputs/rekey/token_columns.json", help="결과 JSON 경로")
    ap.add_argument("--timeout", type=int, default=120, help="문장당 제한 시간(초)")
    a = ap.parse_args(argv)

    started = time.perf_counter()
    with psycopg.connect(superuser_dsn(), connect_timeout=5) as conn:
        conn.read_only = True                                         # 이 세션에서는 쓰기 불가
        with conn.cursor() as cur:
            cur.execute(sql.SQL("SET statement_timeout = {}").format(sql.Literal(a.timeout * 1000)))
            cur.execute("SELECT current_database(), current_user, version()")
            dbname, dbuser, version = cur.fetchone()
            constraints = list_constraints(cur)
            columns = list_columns(cur)
            results = []
            for schema, table, column, data_type, udt in columns:
                name = f"{schema}.{table}.{column}"
                r = scan_column(cur, schema, table, column, data_type)
                r.update({"column": name, "type": udt if data_type == "ARRAY" else data_type,
                          "constraints": constraints.get(name, []),
                          "design": EXPECTED.get(name)})
                results.append(r)
        conn.rollback()

    hits = [r for r in results if r["rows_with_token"]]
    hit_names = {r["column"] for r in hits}
    unexpected = [r for r in hits if r["column"] not in EXPECTED]
    missing = sorted(n for n in EXPECTED if n not in hit_names)
    scanned_names = {r["column"] for r in results}

    print(f"DB {dbname} (접속 {dbuser}) · 검사한 칸 {len(results)}개 · 토큰이 있는 칸 {len(hits)}개 "
          f"· {time.perf_counter() - started:.1f}초\n")
    print(f"{'칸':48} {'행':>7} {'토큰 행':>7}  라벨(출현/고유)  제약  설계")
    for r in hits:
        labels = ", ".join(f"{k} {v['occurrences']}/{v['distinct']}" for k, v in r["labels"].items())
        cons = ",".join(r["constraints"]) or "-"
        design = r["design"] or "★ 설계에 없음"
        print(f"{r['column']:48} {r['rows']:>7} {r['rows_with_token']:>7}  {labels}  {cons}  {design}")
        for p, n in r["json_paths"].items():
            print(f"{'':50}└ {p}  ({n})")

    print("\n[설계에 없는데 토큰이 나온 칸]")
    print("\n".join(f"  - {r['column']}" for r in unexpected) or "  없음")
    print("\n[설계에 있는데 토큰이 안 나온 칸]")
    for n in missing:
        why = "칸 자체가 DB에 없음" if n not in scanned_names else "칸은 있으나 토큰 0건"
        print(f"  - {n}: {why}")
    if not missing:
        print("  없음")

    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    report = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "database": dbname, "user": dbuser, "server_version": version,
        "token_pattern": PG_TOKEN,
        "columns_scanned": len(results),
        "columns_with_token": [r for r in results if r["rows_with_token"]],
        "unexpected_columns": [r["column"] for r in unexpected],
        "expected_but_missing": [{"column": n, "exists": n in scanned_names} for n in missing],
        "columns_without_token": [r["column"] for r in results if not r["rows_with_token"]],
    }
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n결과 저장: {out}")


if __name__ == "__main__":
    main()
