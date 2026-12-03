"""HMAC 키 교체 (재키잉). 설계 문서 'HMAC 키 교체 설계안' 2단계 T9~T11.

    python -m tools.rotate_hmac --status     # 키 번호 상태
    python -m tools.rotate_hmac --prepare    # 새 키 생성 → 키 파일에 HMAC_KEY_V{n} 추가, key_state 에 pending 등록
    python -m tools.rotate_hmac --dry-run    # DB 변경 없음: 대응표·충돌 검사·바뀔 행 수
    python -m tools.rotate_hmac --apply      # 한 트랜잭션: 토큰 치환 → 검증 → 활성 번호 전환 → 커밋
    python -m tools.rotate_hmac --finish     # 키 파일 정리(옛 키 삭제, HMAC_KEY = 새 키) + 문서 메타 파일 재생성

키 파일: .env 의 HMAC_KEY_FILE (레포 밖 권장). 없으면 .env 자체 (starter/config.KEY_FILE).

원리: vault.token_map 에 (label, normalized) 가 있으므로 탐지·임베딩을 다시 하지 않고 새 키로 토큰만 다시 계산한다.
  옛 키는 쓰지 않는다(유출된 키 없이도 교체할 수 있다). 전화번호 끝자리 토큰도 정규화 값에서 다시 만든다.
  임베딩은 토큰을 라벨로 바꾼 사본(EMBED_TOKENS=label)이라 그대로 둔다. 감사 로그(audit.*)는 바꾸지 않는다.
접속: RESET_DSN(app_reset). 적재와 같은 잠금(advisory lock)을 잡으므로 교체 중 적재·업로드는 기다린다.
  검색은 REPEATABLE READ 스냅숏으로 커밋 전 데이터를 계속 읽는다 (starter/chat.answer).
키 값은 화면·로그·결과 파일에 남기지 않는다 (fingerprint = sha256 앞 16자리만).
기록: 단계마다 audit.key_rotation_log 에 1행 (infra/init/10_key_rotation_log.sql). 관리자 화면(service/key_rotation.py)도
  같은 함수를 부른다. 함수는 결과 dict 를 돌려주고, 출력은 CLI(main)만 한다.
한계: 행을 파이썬으로 읽어 고쳐 쓰므로 수천 건 규모용이다. 그 이상은 SQL 일괄 치환이 필요하다.
"""
import argparse
import json
import os
import re
import secrets
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

from psycopg.types.json import Jsonb

from starter import config, db, pii_pipeline

TOKEN_RE = re.compile(r"<([A-Z][A-Z_]*)_[0-9a-f]{8,}>")
PG_TOKEN = r"<[A-Z][A-Z_]*_[0-9a-f]{8,}>"
TAIL_PREFIX = "<PHONE_TAIL_"
ENV_PATH = config.KEY_FILE                       # 키를 쓰고 지우는 파일 (HMAC_KEY_FILE, 없으면 .env)


class RekeyError(RuntimeError):
    """교체를 멈춰야 하는 문제 (커밋 전이면 롤백)."""


# ---------------------------------------------------------------- 치환 (DB 없이 확인: tests/test_rotate_hmac.py)
def remap(token, m):
    if token is None:
        return None
    new = m.get(token)
    if new is None:
        hit = TOKEN_RE.fullmatch(token)
        raise RekeyError(f"token_map 에 없는 토큰이 있습니다 (라벨 {hit.group(1) if hit else '?'})")
    return new


def remap_text(text, m):
    return TOKEN_RE.sub(lambda x: remap(x.group(0), m), text) if text else text


def remap_list(tokens, m):
    return [remap(t, m) for t in tokens or []]


def remap_persons(persons, m):
    return [dict(p, token=remap(p["token"], m)) if p.get("token") else dict(p) for p in persons or []]


def remap_evidence(evidence, m):
    if not evidence or not evidence.get("clues"):
        return evidence
    return dict(evidence, clues=[dict(c, token=remap(c["token"], m)) if c.get("token") else dict(c)
                                 for c in evidence["clues"]])


def remap_clues(clues, m, tail_of):
    """look_up.clues: 끝자리 토큰은 버리고, 식별자 토큰을 바꾼 뒤 전화번호면 새 끝자리 토큰을 다시 붙인다.
    starter/person_ingest.add_phone_tails 와 같은 규칙 (식별자 토큰 + 그 전화번호의 끝자리 토큰, 정렬·중복 제거).
    tail_of: 새 전화번호 토큰 → 새 끝자리 토큰."""
    base = [remap(t, m) for t in clues or [] if not t.startswith(TAIL_PREFIX)]
    return sorted(set(base) | {tail_of[t] for t in base if t in tail_of})


def edit_env_text(text, set_vals=None, remove=()):
    """키 파일(.env 형식) 내용에서 줄 단위로 값 바꾸기·지우기·추가. 주석과 다른 줄은 그대로 둔다."""
    set_vals, remove = dict(set_vals or {}), set(remove)
    newline = "\r\n" if "\r\n" in text else "\n"
    out, seen = [], set()
    for line in text.splitlines():
        stripped = line.strip()
        name = stripped.split("=", 1)[0].strip() if "=" in stripped and not stripped.startswith("#") else None
        if name in remove:
            continue
        if name in set_vals:
            out.append(f"{name}={set_vals[name]}")
            seen.add(name)
            continue
        out.append(line)
    out += [f"{k}={v}" for k, v in set_vals.items() if k not in seen]
    return newline.join(out) + newline


def write_env(set_vals=None, remove=()):
    """키 파일을 임시 파일에 쓴 뒤 바꿔치기 (중간에 끊겨도 반쯤 쓴 파일이 남지 않게)."""
    if not ENV_PATH.is_file():
        raise RekeyError(f"키 파일이 없습니다: {ENV_PATH}")
    raw = ENV_PATH.read_bytes().decode("utf-8")
    tmp = ENV_PATH.with_name(ENV_PATH.name + ".rotate.tmp")
    tmp.write_bytes(edit_env_text(raw, set_vals, remove).encode("utf-8"))
    os.replace(tmp, ENV_PATH)
    for k, v in (set_vals or {}).items():                    # 이 프로세스에도 바로 반영
        os.environ[k] = str(v)
    for k in remove:
        os.environ.pop(k, None)


# ---------------------------------------------------------------- 키 상태
def key_rows(cur, lock=False):
    cur.execute("SELECT version, status, fingerprint, created_at, activated_at, retired_at "
                "FROM policy.key_state ORDER BY version" + (" FOR UPDATE" if lock else ""))
    return cur.fetchall()


def versions(rows):
    active = [r[0] for r in rows if r[1] == "active"]
    pending = [r[0] for r in rows if r[1] == "pending"]
    if len(active) != 1:
        raise RekeyError(f"활성 키 번호가 {len(active)}개입니다 (1개여야 함).")
    if len(pending) > 1:
        raise RekeyError(f"준비 중인 키 번호가 {len(pending)}개입니다 (0~1개여야 함).")
    return active[0], (pending[0] if pending else None)


def has_key(version):
    try:
        pii_pipeline.key_for(version)
        return True
    except RuntimeError:
        return False


LOG_SQL = """INSERT INTO audit.key_rotation_log
    (step, actor, from_version, to_version, fingerprint, rows_changed, seconds, result, error_summary)
    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)"""


def log_step(cur, step, actor, result, from_v=None, to_v=None, fp=None, rows=None, seconds=None, error=None):
    """교체 이력 1행. cur 의 트랜잭션에 함께 들어간다 (prepare·apply 는 교체와 같은 커밋)."""
    cur.execute(LOG_SQL, (step, actor, from_v, to_v, fp, Jsonb(rows or {}),
                          Jsonb({k: round(v, 3) for k, v in (seconds or {}).items()}), result,
                          (error or "")[:500] or None))


def log_separately(step, actor, result, **kw):
    """따로 연결해 1행 남긴다 (실패 기록, dry_run·finish). 기록이 안 되면 그 사유를 돌려준다 (단계 결과는 그대로)."""
    try:
        with db.reset_conn() as conn, conn.cursor() as cur:
            log_step(cur, step, actor, result, **kw)
        return None
    except Exception as exc:                                 # 표가 없거나 DB 문제: 단계 자체를 실패로 바꾸지 않는다
        return f"교체 이력 기록 실패: {type(exc).__name__}: {exc}"


def _error_text(exc):
    return f"{type(exc).__name__}: {exc}"


def status():
    """키 번호 상태. 키 값은 돌려주지 않는다 (있는지, fingerprint 가 맞는지만)."""
    with db.reset_conn() as conn, conn.cursor() as cur:
        rows = key_rows(cur)
        conn.rollback()
    leftover = []
    if os.getenv("HMAC_KEY_FILE"):                         # 옮긴 뒤 .env 에 키 줄이 남아 있으면 .env 값이 먼저 쓰인다
        from dotenv import dotenv_values
        leftover = sorted(k for k in dotenv_values(config.ROOT / ".env") if k == "HMAC_KEY" or k.startswith("HMAC_KEY_V"))
    out = []
    for v, st, fp, created, activated, retired in rows:
        mine = has_key(v)
        out.append({"version": v, "status": st, "fingerprint": fp, "has_key": mine,
                    "key_mismatch": bool(fp and mine and pii_pipeline.key_fingerprint(v) != fp),
                    "created_at": created, "activated_at": activated, "retired_at": retired})
    return {"key_file": str(ENV_PATH), "key_file_set": bool(os.getenv("HMAC_KEY_FILE")),
            "env_leftover": leftover, "versions": out}


def history(limit=20):
    """최근 교체 이력 (새것부터)."""
    with db.reset_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT created_at, step, actor, from_version, to_version, fingerprint, rows_changed, seconds, "
                    "result, error_summary FROM audit.key_rotation_log ORDER BY log_id DESC LIMIT %s", (limit,))
        cols = [d.name for d in cur.description]
        rows = [dict(zip(cols, r)) for r in cur.fetchall()]
        conn.rollback()
    return rows


def prepare(actor="cli"):
    """새 키를 만들어 키 파일에 넣고 pending 으로 등록. 이미 pending 이 있으면 그 번호를 돌려준다."""
    try:
        with db.reset_conn() as conn, conn.cursor() as cur:
            rows = key_rows(cur, lock=True)
            active, pending = versions(rows)
            fp_active = {r[0]: r[2] for r in rows}[active]
            if fp_active is None and has_key(active):         # 교체 전 1번: 지금 키의 fingerprint 를 적어 둔다
                cur.execute("UPDATE policy.key_state SET fingerprint = %s WHERE version = %s",
                            (pii_pipeline.key_fingerprint(active), active))
            if pending is not None:
                if not has_key(pending):
                    raise RekeyError(f"{pending}번이 pending 인데 키 파일에 HMAC_KEY_V{pending} 이 없습니다.")
                conn.commit()
                return {"from": active, "version": pending, "fingerprint": pii_pipeline.key_fingerprint(pending),
                        "already": True}
            new_version = max(r[0] for r in rows) + 1
            write_env({f"HMAC_KEY_V{new_version}": secrets.token_hex(32)})   # 키 값은 출력하지 않는다
            fp = pii_pipeline.key_fingerprint(new_version)
            cur.execute("INSERT INTO policy.key_state (version, fingerprint, status) VALUES (%s, %s, 'pending')",
                        (new_version, fp))
            log_step(cur, "prepare", actor, "success", from_v=active, to_v=new_version, fp=fp)
            # 키 파일에는 이미 썼다. 이 커밋이 실패하면 키 파일에 쓰이지 않은 번호의 키가 남지만,
            # key_state 에 없는 번호라 쓰이지 않고 다음 prepare 가 같은 번호로 덮어쓴다.
        return {"from": active, "version": new_version, "fingerprint": fp, "already": False}
    except Exception as exc:
        log_separately("prepare", actor, "failed", error=_error_text(exc))
        raise


# ---------------------------------------------------------------- 계획 (대응표 + 바뀔 행)
def build_plan(cur, new_version):
    """새 키로 모든 토큰의 대응표를 만들고, 바뀔 행을 계산한다. DB 는 읽기만 한다."""
    from starter.clarify import phone_tail_token
    cur.execute("SELECT token, label, normalized, originals FROM vault.token_map")
    token_rows = cur.fetchall()
    m, new_rows, tail_of = {}, [], {}
    with pii_pipeline.use_key(new_version):
        for token, label, normalized, originals in token_rows:
            new = pii_pipeline.make_token(label, normalized)
            m[token] = new
            new_rows.append((new, label, normalized, originals))
            if label == "phone_number":
                digits = "".join(c for c in normalized if c.isdigit())
                if len(digits) >= 4:
                    tail_of[new] = phone_tail_token(digits[-4:])
    problems = []
    if len(set(m.values())) != len(m):
        problems.append(f"새 토큰끼리 충돌 {len(m) - len(set(m.values()))}건")
    if any(t == n for t, n in m.items()):
        problems.append("새 키로 만든 토큰이 지금 토큰과 같습니다 (같은 키로 교체하려는 것인지 확인)")
    elif set(m.values()) & set(m):
        problems.append(f"새 토큰이 기존 토큰과 겹침 {len(set(m.values()) & set(m))}건")
    if problems:
        raise RekeyError("; ".join(problems))

    plan = {"map": m, "new_rows": new_rows, "tail_of": tail_of,
            "chunks": [], "person_info": [], "look_up": [], "doc_meta": [], "rows": {}}
    cur.execute("SELECT chunk_id, masked_text, tokens, persons FROM rag.chunks")
    for chunk_id, text, tokens, persons in (rows := cur.fetchall()):
        new = (remap_text(text, m), remap_list(tokens, m), remap_persons(persons, m))
        if new != (text, list(tokens or []), list(persons or [])):
            plan["chunks"].append((new[0], new[1], Jsonb(new[2]), chunk_id))
    plan["rows"]["chunks"] = len(rows)
    cur.execute("SELECT person_id, token, info_label, evidence FROM vault.person_info")
    for pid, token, info, evidence in (rows := cur.fetchall()):
        new = (remap(token, m), remap_list(info, m), remap_evidence(evidence, m))
        plan["person_info"].append((new[0], new[1], Jsonb(new[2]) if new[2] is not None else None, pid))
    plan["rows"]["person_info"] = len(rows)
    cur.execute("SELECT chunk_id, person_id, token, clues FROM rag.look_up")
    for chunk_id, pid, token, clues in (rows := cur.fetchall()):
        plan["look_up"].append((remap(token, m), remap_clues(clues, m, tail_of), chunk_id, pid))
    plan["rows"]["look_up"] = len(rows)
    cur.execute("SELECT doc_id, owner_token FROM rag.doc_meta")
    for doc_id, owner in (rows := cur.fetchall()):
        if owner:
            plan["doc_meta"].append((remap(owner, m), doc_id))
    plan["rows"]["doc_meta"] = len(rows)
    plan["rows"]["token_map"] = len(token_rows)
    cur.execute("SELECT count(*) FROM vault.person_registry")
    plan["rows"]["person_registry"] = cur.fetchone()[0]
    return plan


def summarize(plan):
    return {"token_map": len(plan["new_rows"]), "chunks": len(plan["chunks"]),
            "person_info": len(plan["person_info"]), "look_up": len(plan["look_up"]),
            "doc_meta": len(plan["doc_meta"]), "phone_tail": len(plan["tail_of"])}


def dry_run(actor="cli"):
    """DB 를 바꾸지 않고 대응표·충돌 검사·바뀔 행 수를 계산한다."""
    t0 = time.perf_counter()
    active = pending = None
    try:
        with db.reset_conn() as conn, conn.cursor() as cur:
            active, pending = versions(key_rows(cur))
            if pending is None:
                raise RekeyError("준비된 키가 없습니다. 먼저 새 키를 준비하세요 (--prepare).")
            plan = build_plan(cur, pending)
            conn.rollback()
    except Exception as exc:
        log_separately("dry_run", actor, "failed", from_v=active, to_v=pending, error=_error_text(exc))
        raise
    result = {"from": active, "to": pending, "fingerprint": pii_pipeline.key_fingerprint(pending),
              "rows_changed": summarize(plan), "rows_total": plan["rows"],
              "seconds": {"계산": time.perf_counter() - t0}}
    result["log_warning"] = log_separately("dry_run", actor, "success", from_v=active, to_v=pending,
                                           fp=result["fingerprint"], rows=result["rows_changed"],
                                           seconds=result["seconds"])
    return result


# ---------------------------------------------------------------- 실행
VERIFY_SQL = {
    "청크 본문": f"""SELECT count(*) FROM rag.chunks c, regexp_matches(c.masked_text, '{PG_TOKEN}', 'g') x
                    WHERE NOT EXISTS (SELECT 1 FROM vault.token_map t WHERE t.token = x[1])""",
    "청크 tokens": """SELECT count(*) FROM rag.chunks c, unnest(c.tokens) x
                     WHERE NOT EXISTS (SELECT 1 FROM vault.token_map t WHERE t.token = x)""",
    "청크 persons": """SELECT count(*) FROM rag.chunks c, jsonb_array_elements(c.persons) p
                      WHERE p->>'token' IS NOT NULL
                        AND NOT EXISTS (SELECT 1 FROM vault.token_map t WHERE t.token = p->>'token')""",
    "인물 token": """SELECT count(*) FROM vault.person_info i
                    WHERE NOT EXISTS (SELECT 1 FROM vault.token_map t WHERE t.token = i.token)""",
    "인물 info_label": """SELECT count(*) FROM vault.person_info i, unnest(i.info_label) x
                         WHERE NOT EXISTS (SELECT 1 FROM vault.token_map t WHERE t.token = x)""",
    "인물 evidence": """SELECT count(*) FROM vault.person_info i,
                              jsonb_array_elements(COALESCE(i.evidence->'clues', '[]'::jsonb)) c
                       WHERE c->>'token' IS NOT NULL
                         AND NOT EXISTS (SELECT 1 FROM vault.token_map t WHERE t.token = c->>'token')""",
    "look_up clues": """SELECT count(*) FROM rag.look_up l, unnest(l.clues) x
                       WHERE x NOT LIKE '<PHONE\\_TAIL\\_%%'
                         AND NOT EXISTS (SELECT 1 FROM vault.token_map t WHERE t.token = x)""",
    "문서 담당자": """SELECT count(*) FROM rag.doc_meta d WHERE d.owner_token IS NOT NULL
                       AND NOT EXISTS (SELECT 1 FROM vault.token_map t WHERE t.token = d.owner_token)""",
}
COUNT_SQL = {"chunks": "rag.chunks", "person_info": "vault.person_info", "look_up": "rag.look_up",
             "doc_meta": "rag.doc_meta", "token_map": "vault.token_map", "person_registry": "vault.person_registry"}


def verify(cur, plan, new_version):
    """커밋 전 검증. 하나라도 틀리면 RekeyError → 롤백."""
    bad = []
    for name, sql in VERIFY_SQL.items():                 # 모든 토큰이 새 token_map 에 있다 = 옛 토큰이 남지 않았다
        cur.execute(sql.replace("%%", "%"))
        n = cur.fetchone()[0]
        if n:
            bad.append(f"{name}: token_map 에 없는 토큰 {n}개")
    for key, table in COUNT_SQL.items():                 # 행 수가 그대로다
        cur.execute(f"SELECT count(*) FROM {table}")
        n = cur.fetchone()[0]
        if n != plan["rows"][key]:
            bad.append(f"{table}: 행 수 {plan['rows'][key]} → {n}")
    cur.execute("SELECT token, label, normalized FROM vault.token_map")   # token_map 이 모두 새 키 토큰이다
    with pii_pipeline.use_key(new_version):
        wrong = sum(1 for t, label, norm in cur.fetchall() if pii_pipeline.make_token(label, norm) != t)
    if wrong:
        bad.append(f"token_map: 새 키로 다시 계산한 값과 다른 토큰 {wrong}개")
    tails = set(plan["tail_of"].values())
    cur.execute("SELECT DISTINCT x FROM rag.look_up, unnest(clues) x WHERE x LIKE '<PHONE\\_TAIL\\_%'")
    stray = sum(1 for (t,) in cur.fetchall() if t not in tails)
    if stray:
        bad.append(f"look_up clues: 새 키로 만들지 않은 끝자리 토큰 {stray}개")
    if bad:
        raise RekeyError("검증 실패 → 롤백: " + "; ".join(bad))


APPLY_STEPS = ("잠금 대기", "대응표·계획", "치환", "검증", "커밋")


def apply(actor="cli", progress=None):
    """한 트랜잭션: 잠금 → 대응표 → 치환 → 검증 → 활성 번호 전환·이력 기록 → 커밋.
    progress(단계 이름): 각 단계를 시작할 때 부른다 (관리자 화면 진행 표시)."""
    from starter.person_ingest import lock_resolution
    progress = progress or (lambda step: None)
    times = {}
    active = pending = None
    t_all = time.perf_counter()
    try:
        with db.reset_conn() as conn, conn.cursor() as cur:
            progress("잠금 대기")
            t = time.perf_counter()
            lock_resolution(cur)                          # 적재·업로드와 같은 잠금 (교체 중에는 기다리게 함)
            times["잠금 대기"] = time.perf_counter() - t
            active, pending = versions(key_rows(cur, lock=True))
            if pending is None:
                raise RekeyError("준비된 키가 없습니다. 먼저 새 키를 준비하세요 (--prepare).")

            progress("대응표·계획")
            t = time.perf_counter()
            plan = build_plan(cur, pending)
            times["대응표·계획"] = time.perf_counter() - t

            progress("치환")
            t = time.perf_counter()
            old_tokens = list(plan["map"])
            cur.executemany("INSERT INTO vault.token_map (token, label, normalized, originals) VALUES (%s, %s, %s, %s)",
                            plan["new_rows"])
            cur.executemany("UPDATE rag.look_up SET token = %s, clues = %s WHERE chunk_id = %s AND person_id = %s",
                            plan["look_up"])              # FK: 새 token_map 행이 있은 뒤, 옛 행을 지우기 전
            cur.executemany("UPDATE rag.chunks SET masked_text = %s, tokens = %s, persons = %s WHERE chunk_id = %s",
                            plan["chunks"])
            cur.executemany("UPDATE vault.person_info SET token = %s, info_label = %s, evidence = %s WHERE person_id = %s",
                            plan["person_info"])
            cur.executemany("UPDATE rag.doc_meta SET owner_token = %s WHERE doc_id = %s", plan["doc_meta"])
            cur.execute("DELETE FROM vault.token_map WHERE token = ANY(%s)", (old_tokens,))
            times["치환"] = time.perf_counter() - t

            progress("검증")
            t = time.perf_counter()
            verify(cur, plan, pending)
            times["검증"] = time.perf_counter() - t

            hold = float(os.getenv("REKEY_TEST_HOLD_SECONDS", "0") or 0)   # 무중단 측정 전용(tools/rekey_load_test.py), 기본 0
            if hold > 0:                                  # 잠금·미커밋 상태를 늘려 '교체 도중' 검색·업로드를 재현한다
                progress("테스트 대기")
                t = time.perf_counter()
                time.sleep(hold)
                times["테스트 대기"] = time.perf_counter() - t

            progress("커밋")
            cur.execute("UPDATE policy.key_state SET status = 'retired', retired_at = now() WHERE version = %s", (active,))
            cur.execute("UPDATE policy.key_state SET status = 'active', activated_at = now() WHERE version = %s", (pending,))
            fp = pii_pipeline.key_fingerprint(pending)
            counts = summarize(plan)
            times["전체(커밋 전)"] = time.perf_counter() - t_all
            log_step(cur, "apply", actor, "success", from_v=active, to_v=pending, fp=fp, rows=counts, seconds=times)
            t = time.perf_counter()
            conn.commit()                                 # 토큰 치환·활성 번호 전환·이력이 함께 보인다
            times["커밋"] = time.perf_counter() - t
    except Exception as exc:                              # with 블록이 롤백한 뒤 실패 기록
        times["전체"] = time.perf_counter() - t_all
        log_separately("apply", actor, "failed", from_v=active, to_v=pending, seconds=times, error=_error_text(exc))
        raise
    times["전체"] = time.perf_counter() - t_all

    out = config.OUT_DIR / "rekey" / f"rotation_{datetime.now():%Y%m%d_%H%M%S}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    result = {"from": active, "to": pending, "fingerprint": fp, "rows_changed": counts, "rows_total": plan["rows"],
              "seconds": {k: round(v, 3) for k, v in times.items()}}
    out.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    result["record"] = str(out)
    return result


def finish(actor="cli"):
    """키 파일 정리(HMAC_KEY = 활성 키, 옛 키 삭제) → 이 프로세스 메모리에서 옛 키 삭제 → 문서 메타 파일 다시 만들기."""
    active = None
    try:
        with db.reset_conn() as conn, conn.cursor() as cur:
            rows = key_rows(cur)
            conn.rollback()
        active, pending = versions(rows)
        if pending is not None:
            raise RekeyError(f"{pending}번이 아직 pending 입니다. 교체(--apply)를 먼저 실행하세요.")
        if not has_key(active):
            raise RekeyError(f"키 파일에 활성 키(HMAC_KEY_V{active})가 없습니다.")
        retired = [r[0] for r in rows if r[1] == "retired"]
        new_key = pii_pipeline.key_for(active).decode()
        write_env({"HMAC_KEY": new_key, "HMAC_KEY_VERSION": active},
                  remove=[f"HMAC_KEY_V{v}" for v in retired])
        pii_pipeline.forget_keys(retired)                 # 서버 안에서 부르면 서버 메모리의 옛 키도 지워진다
        t = time.perf_counter()
        proc = subprocess.run([sys.executable, "-m", "starter.doc_meta"], cwd=config.ROOT,
                              capture_output=True, text=True, encoding="utf-8", errors="replace")
        doc_meta_seconds = time.perf_counter() - t
        if proc.returncode != 0:
            tail = (proc.stdout + proc.stderr).strip().splitlines()[-5:]
            raise RekeyError(f"문서 메타 파일 다시 만들기 실패 (exit {proc.returncode}): {' / '.join(tail)}")
    except Exception as exc:
        log_separately("finish", actor, "failed", to_v=active, error=_error_text(exc))
        raise
    stale = sorted(p.name for pat in ("pseudo_*.jsonl", "person_resolution_*.json", "ingest_checkpoint_*.json")
                   for p in config.OUT_DIR.glob(pat))
    result = {"active": active, "fingerprint": pii_pipeline.key_fingerprint(active), "removed": retired,
              "stale_outputs": stale, "seconds": {"문서 메타": round(doc_meta_seconds, 3)}}
    result["log_warning"] = log_separately("finish", actor, "success", to_v=active, fp=result["fingerprint"],
                                           seconds=result["seconds"])
    return result


# ---------------------------------------------------------------- CLI 출력
def _print_status(r):
    print(f"키 파일: {r['key_file']}" + ("" if r["key_file_set"] else "  (HMAC_KEY_FILE 없음 → .env)"))
    if r["env_leftover"]:
        print(f"  ★ .env 에 키 줄이 남아 있습니다 ({', '.join(r['env_leftover'])}). 키 파일로 옮기고 .env 에서는 지우세요.")
    print(f"{'번호':>4} {'상태':8} {'fingerprint':16}  {'키 파일에 키':14} 활성화 / 폐기 시각")
    for v in r["versions"]:
        mine = ("있음(★다른 키)" if v["key_mismatch"] else "있음") if v["has_key"] else "없음"
        print(f"{v['version']:>4} {v['status']:8} {v['fingerprint'] or '(미확인)':16}  {mine:14} "
              f"{v['activated_at'] or '-'} / {v['retired_at'] or '-'}")


def _print_warning(r):
    if r.get("log_warning"):
        print(f"  ★ {r['log_warning']}")


def main(argv=None):
    ap = argparse.ArgumentParser(description="HMAC 키 교체 (재키잉)")
    g = ap.add_mutually_exclusive_group(required=True)
    for flag in ("--status", "--prepare", "--dry-run", "--apply", "--finish"):
        g.add_argument(flag, action="store_true")
    a = ap.parse_args(argv)
    try:
        if a.status:
            _print_status(status())
        elif a.prepare:
            r = prepare()
            if r["already"]:
                print(f"이미 준비된 키가 있습니다: {r['version']}번 (fingerprint {r['fingerprint']})")
            else:
                print(f"새 키 준비: {r['version']}번 (fingerprint {r['fingerprint']}) → {ENV_PATH} 에 "
                      f"HMAC_KEY_V{r['version']} 추가, 상태 pending")
                print("켜져 있는 웹 서버는 재시작 없이 첫 사용 때 키 파일에서 새 키를 읽습니다.")
        elif a.dry_run:
            r = dry_run()
            print(f"교체 예정: {r['from']}번 → {r['to']}번 (DB 변경 없음)")
            print("검사: 대응 누락 0 · 새 토큰 충돌 0 · 기존 토큰과 겹침 0")
            print(f"바뀔 행: {r['rows_changed']}")
            print(f"전체 행: {r['rows_total']}")
            print(f"계산 시간: {r['seconds']['계산']:.2f}초")
            _print_warning(r)
        elif a.apply:
            r = apply(progress=lambda step: print(f"  … {step}"))
            print(f"교체 완료: {r['from']}번 → {r['to']}번 (fingerprint {r['fingerprint']})")
            print(f"바뀐 행: {r['rows_changed']}")
            print("시간(초): " + ", ".join(f"{k} {v:.2f}" for k, v in r["seconds"].items()))
            print(f"기록: {r['record']}")
            print("다음: 비교(tools.rekey_baseline) 후 --finish 로 키 파일의 옛 키를 지우세요.")
        elif a.finish:
            r = finish()
            print(f"키 파일 정리({ENV_PATH}): HMAC_KEY = {r['active']}번 키, HMAC_KEY_VERSION={r['active']}, "
                  f"옛 키 삭제 {r['removed'] or '없음'}")
            print(f"문서 메타 파일 다시 만듦 ({r['seconds']['문서 메타']:.2f}초)")
            if r["stale_outputs"]:
                print(f"옛 토큰이 남은 산출물 (지우지 않음, 다음 적재 때 새로 만들어짐): {', '.join(r['stale_outputs'])}")
            print("다른 곳에서 켜져 있는 웹 서버의 메모리에는 옛 키가 남아 있습니다. 편한 때 서버를 다시 시작하세요.")
            _print_warning(r)
    except RekeyError as exc:
        raise SystemExit(f"중단: {exc}")


if __name__ == "__main__":
    main()
