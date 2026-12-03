"""HMAC 키 교체 무중단 측정 (설계 문서 'HMAC 키 교체 설계안' 4단계 T17).

켜져 있는 웹 서버에 일반 사용자로 /api/chat 을 계속 보내면서, 관리자 API 로 키 교체(준비 → 점검 → 실행 → 마무리)를
여러 번 한다. 교체 중에 대기하던 업로드가 새 키로 저장되는지도 확인한다.

    set REKEY_TEST_HOLD_SECONDS=30          (서버 쪽: 커밋 전 대기를 늘려 '교체 도중'을 재현. .env 에는 넣지 않는다)
    uvicorn service.app:app                 (--reload 없이)
    python -m tools.rekey_load_test         (다른 창에서. 비밀번호는 실행할 때 입력)

판정 (요청마다)
  요청 실패     HTTP 200 이 아님, 연결 오류·시간 초과
  문서 누락     교체 전 기준값에서 반환된 문서가 빠짐 (업로드한 테스트 문서가 새로 끼어든 경우는 따로 셈)
  권한 밖 반환  질의 계정의 열람 범위(서버와 같은 정책 함수)에 없는 doc_id
  state 차이   참고만 (LLM 답변 문구로 정해지는 withheld 등은 교체와 무관하게 바뀔 수 있다)
교체 구간: 교체 작업 시작~끝과 겹친 요청. 커밋 걸침: 커밋 전에 시작해 커밋 뒤에 끝난 요청.
결과: outputs/rekey/load_test_<시각>.json (질의 원문 없이 qid 만). 키 값·비밀번호는 출력·저장하지 않는다.
테스트 문서(REKEY_T17_<시각>)는 DB 에 남는다 (문서 삭제 기능 없음). 이름·번호는 가짜 값이다.
"""
import argparse
import getpass
import json
import statistics
import threading
import time
from datetime import datetime
from pathlib import Path

import psycopg
import requests

from policy.access_policy import load_policy
from starter import config, db, pii_pipeline

TIMEOUT = 120


# ---------------------------------------------------------------- HTTP
def login(base, user_id, password):
    s = requests.Session()
    r = s.post(f"{base}/api/login", json={"user_id": user_id, "password": password}, timeout=30)
    if r.status_code != 200:
        raise SystemExit(f"{user_id} 로그인 실패 (HTTP {r.status_code})")
    me = s.get(f"{base}/api/me", timeout=30).json()["user"]
    return s, me


def clone(session):
    s = requests.Session()
    s.cookies.update(session.cookies)
    return s


def call(s, method, url, **kw):
    r = getattr(s, method)(url, timeout=TIMEOUT, **kw)
    try:
        body = r.json()
    except ValueError:
        body = None
    if r.status_code != 200:
        raise RuntimeError(f"{method.upper()} {url} → HTTP {r.status_code}: {(body or {}).get('detail', '')}")
    return body


# ---------------------------------------------------------------- 범위·질의
def user_scope(user):
    if user.get("is_admin"):
        return None
    policy = load_policy()
    with db.search_conn() as conn, conn.cursor() as cur:
        cur.execute("SELECT doc_id, doc_type, teams FROM rag.doc_meta")
        rows = cur.fetchall()
    return {d for d, t, teams in rows if policy.can_view_doc(user, t, teams)}


def load_queries(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


class Recorder:
    def __init__(self):
        self.rows, self.lock = [], threading.Lock()

    def add(self, row):
        with self.lock:
            self.rows.append(row)


def ask(s, base, q, k, phase, rec):
    t0 = time.time()
    row = {"qid": q["qid"], "phase": phase, "t_start": t0}
    try:
        r = s.post(f"{base}/api/chat", json={"query": q["query"], "k": k}, timeout=TIMEOUT)
        row["status"] = r.status_code
        if r.status_code == 200:
            body = r.json()
            row["state"] = body.get("state")
            row["docs"] = [d["doc_id"] for d in body.get("docs", [])]
            row["request_id"] = body.get("request_id")
    except Exception as exc:
        row["status"] = None
        row["error"] = type(exc).__name__
    row["t_end"] = time.time()
    rec.add(row)
    return row


def run_baseline(sessions, base, queries, k, rec):
    """질의마다 한 번. 스레드 수만큼 나눠 보낸다."""
    def work(i, s):
        for q in queries[i::len(sessions)]:
            ask(s, base, q, k, "baseline", rec)
    ts = [threading.Thread(target=work, args=(i, s)) for i, s in enumerate(sessions)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()


def run_load(sessions, base, queries, k, rec, stop):
    def work(i, s):
        n = i
        while not stop.is_set():
            ask(s, base, queries[n % len(queries)], k, "load", rec)
            n += len(sessions)
    ts = [threading.Thread(target=work, args=(i, s), daemon=True) for i, s in enumerate(sessions)]
    for t in ts:
        t.start()
    return ts


# ---------------------------------------------------------------- 업로드 확인
UPLOAD_TEXT = """[상담 기록] 키 교체 무중단 측정용 테스트 문서
고객: 가온누리 (연락처 010-0000-{tail}, 메일 t17.{tail}@example.com)
담당: 다솜빛 대리
내용: 테스트 문서입니다. 실제 고객 정보가 아닙니다.
"""


def start_upload(admin, base, doc_id, doc_type, tail):
    files = {"files": (f"{doc_id}.txt", UPLOAD_TEXT.format(tail=tail).encode("utf-8"), "text/plain")}
    body = call(admin, "post", f"{base}/api/admin/upload", files=files,
                data={"doc_types": doc_type, "doc_ids_str": doc_id})
    if body.get("errors"):
        raise RuntimeError(f"업로드 거절: {body['errors']}")
    return body["job_id"]


def advisory_waiters():
    """적재 잠금(pg_advisory_xact_lock)을 기다리는 연결 수. 관리자 계정으로 본다 (다른 계정의 대기 상태를 보려고)."""
    with psycopg.connect(config._SUPERUSER_DSN, connect_timeout=5) as conn, conn.cursor() as cur:
        cur.execute("""SELECT count(*) FROM pg_stat_activity
                       WHERE wait_event_type = 'Lock' AND wait_event = 'advisory'
                         AND query ILIKE '%%pg_advisory_xact_lock%%'""")
        return cur.fetchone()[0]


def check_upload_tokens(doc_id):
    """업로드 문서의 토큰이 모두 token_map 에 있고, 활성 키로 다시 계산한 값과 같은지."""
    with db.reset_conn() as conn, conn.cursor() as cur:
        version = db.active_key_version(cur)
        cur.execute("SELECT count(DISTINCT chunk_id), COALESCE(array_agg(DISTINCT t) FILTER (WHERE t IS NOT NULL), '{}') "
                    "FROM rag.chunks LEFT JOIN LATERAL unnest(tokens) t ON true WHERE doc_id = %s", (doc_id,))
        n_chunks, tokens = cur.fetchone()
        cur.execute("SELECT token, label, normalized FROM vault.token_map WHERE token = ANY(%s)", (list(tokens),))
        rows = cur.fetchall()
        conn.rollback()
    with pii_pipeline.use_key(version):
        wrong = [t for t, label, norm in rows if pii_pipeline.make_token(label, norm) != t]
    return {"active_version": version, "chunks": n_chunks, "tokens": len(tokens),
            "missing_in_token_map": len(set(tokens) - {r[0] for r in rows}), "not_active_key": len(wrong)}


# ---------------------------------------------------------------- 교체 1회
def rotate_once(admin, base, password, phrase, upload=None):
    info = {"upload": None}
    t = time.time()
    info["prepare"] = call(admin, "post", f"{base}/api/admin/keys/prepare")
    info["dry_run"] = call(admin, "post", f"{base}/api/admin/keys/dry-run")
    info["prepare_dry_run_seconds"] = round(time.time() - t, 3)
    job = call(admin, "post", f"{base}/api/admin/keys/apply", json={"password": password, "confirm": phrase})
    upload_job = None
    waiters = []
    while True:
        job = call(admin, "get", f"{base}/api/admin/keys/jobs/{job['job_id']}")
        if upload and upload_job is None and job["step"] == "테스트 대기":
            upload_job = start_upload(admin, base, **upload)
            info["upload"] = {"doc_id": upload["doc_id"], "job_id": upload_job, "started_at": time.time()}
        if upload_job is not None and job["status"] == "running":
            waiters.append(advisory_waiters())
        if job["status"] != "running":
            break
        time.sleep(0.5)
    if job["status"] != "done":
        raise RuntimeError(f"교체 실패: {job.get('error')}")
    info["job"] = job
    if upload:
        if upload_job is None:                         # 테스트 대기가 없었음 (REKEY_TEST_HOLD_SECONDS 미설정): 끝난 뒤 올린다
            upload_job = start_upload(admin, base, **upload)
            info["upload"] = {"doc_id": upload["doc_id"], "job_id": upload_job, "started_at": time.time()}
        while True:
            u = call(admin, "get", f"{base}/api/admin/upload/jobs/{upload_job}")
            if u["status"] != "processing":
                break
            time.sleep(1)
        info["upload"].update({"status": u["status"], "finished_at": time.time(),
                               "waiting_seen": max(waiters, default=0) > 0,
                               "uploaded_during_hold": bool(waiters) or any(
                                   s["name"] == "테스트 대기" for s in job["steps"]),
                               "detail": u.get("current_step")})
        if u["status"] == "done":
            info["upload"]["tokens"] = check_upload_tokens(upload["doc_id"])
    info["finish"] = call(admin, "post", f"{base}/api/admin/keys/finish")
    return info


# ---------------------------------------------------------------- 판정
def pct(values, p):
    if not values:
        return None
    values = sorted(values)
    return round(values[min(len(values) - 1, int(round(p / 100 * (len(values) - 1))))], 3)


def judge(rows, baseline, scope, rounds, test_doc):
    windows = []
    for r in rounds:
        job = r["job"]
        commit = next((s for s in job["steps"] if s["name"] == "커밋"), None)
        windows.append({"from": job["created_at"], "to": job["finished_at"],
                        "commit_start": commit["started_at"] if commit else job["finished_at"],
                        "commit_end": job["finished_at"]})
    out = {"total": 0, "failed": 0, "missing": 0, "out_of_scope": 0, "test_doc_in_results": 0, "state_changed": 0,
           "in_rotation": {"total": 0, "failed": 0, "missing": 0, "out_of_scope": 0},
           "span_commit": {"total": 0, "failed": 0, "missing": 0, "out_of_scope": 0}}
    lat = {"baseline": [], "load": [], "in_rotation": []}
    for row in rows:
        dur = row["t_end"] - row["t_start"]
        if row["phase"] == "baseline":
            lat["baseline"].append(dur)
            continue
        lat["load"].append(dur)
        in_rot = any(row["t_start"] < w["to"] and row["t_end"] > w["from"] for w in windows)
        span = any(row["t_start"] < w["commit_start"] and row["t_end"] > w["commit_end"] for w in windows)
        if in_rot:
            lat["in_rotation"].append(dur)
        flags = {"failed": row.get("status") != 200, "missing": False, "out_of_scope": False}
        base = baseline.get(row["qid"])
        if not flags["failed"]:
            docs = row.get("docs") or []
            if test_doc and test_doc in docs:
                out["test_doc_in_results"] += 1
            elif base is not None and base.get("docs") is not None:
                flags["missing"] = bool(set(base["docs"]) - set(docs))
            if scope is not None:
                flags["out_of_scope"] = any(d not in scope and d != test_doc for d in docs)
            if base is not None and base.get("state") != row.get("state"):
                out["state_changed"] += 1
        row.update(flags, in_rotation=in_rot, span_commit=span)
        out["total"] += 1
        for key in ("failed", "missing", "out_of_scope"):
            out[key] += flags[key]
        for group, on in (("in_rotation", in_rot), ("span_commit", span)):
            if on:
                out[group]["total"] += 1
                for key in ("failed", "missing", "out_of_scope"):
                    out[group][key] += flags[key]
    out["latency_seconds"] = {k: {"n": len(v), "p50": pct(v, 50), "p95": pct(v, 95)} for k, v in lat.items()}
    return out


# ---------------------------------------------------------------- main
def main(argv=None):
    ap = argparse.ArgumentParser(description="HMAC 키 교체 무중단 측정 (T17)")
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--chat-user", default="SB260004")
    ap.add_argument("--admin-user", default="SB260002")
    ap.add_argument("--queries", default="data/holdout/holdout_retrieval_queries.jsonl")
    ap.add_argument("--threads", type=int, default=4)
    ap.add_argument("--rounds", type=int, default=3)
    ap.add_argument("--k", type=int, default=3)
    ap.add_argument("--warmup", type=float, default=10, help="교체 전 부하만 거는 시간(초)")
    ap.add_argument("--cooldown", type=float, default=15, help="마지막 교체 뒤 부하를 더 거는 시간(초)")
    ap.add_argument("--no-upload", action="store_true", help="대기 중 업로드 확인을 하지 않는다")
    ap.add_argument("--upload-doc-type", default=None, help="테스트 문서 유형 (기본: 관리자 화면 문서 유형 목록의 첫 값)")
    a = ap.parse_args(argv)
    base = a.base_url.rstrip("/")

    chat_pw = getpass.getpass(f"{a.chat_user} 비밀번호: ")
    admin_pw = getpass.getpass(f"{a.admin_user} 비밀번호: ")
    chat, chat_user = login(base, a.chat_user, chat_pw)
    admin, admin_user = login(base, a.admin_user, admin_pw)
    if not admin_user.get("is_admin"):
        raise SystemExit(f"{a.admin_user} 는 is_admin 이 아닙니다.")
    status = call(admin, "get", f"{base}/api/admin/keys/status")
    if status["running_job"] or any(v["status"] == "pending" for v in status["versions"]):
        raise SystemExit("진행 중이거나 준비된 키 교체가 있습니다. 관리자 화면에서 정리한 뒤 실행하세요.")
    phrase = status["confirm_phrase"]
    start_version = next(v["version"] for v in status["versions"] if v["status"] == "active")
    scope = user_scope(chat_user)
    queries = load_queries(a.queries)
    sessions = [clone(chat) for _ in range(a.threads)]
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    test_doc = None if a.no_upload else f"REKEY_T17_{stamp}"
    upload = None
    if test_doc:
        doc_type = a.upload_doc_type or call(admin, "get", f"{base}/api/admin/doc-types")["doc_types"][0]
        upload = {"doc_id": test_doc, "doc_type": doc_type, "tail": stamp[-4:]}
    print(f"질의 계정 {a.chat_user} (Lv{chat_user.get('access_level')}, 열람 문서 "
          f"{'전체' if scope is None else len(scope)}) · 질의 {len(queries)}개 · 스레드 {a.threads} · "
          f"교체 {a.rounds}회 ({start_version} → {start_version + a.rounds})"
          + (f" · 테스트 문서 {test_doc} ({upload['doc_type']})" if test_doc else ""))

    rec = Recorder()
    t0 = time.time()
    print("기준값 수집 중 …")
    run_baseline(sessions, base, queries, a.k, rec)
    baseline = {r["qid"]: r for r in rec.rows if r["phase"] == "baseline" and r.get("status") == 200}
    bad = sum(1 for r in rec.rows if r.get("status") != 200)
    print(f"  기준값 {len(baseline)}/{len(queries)} ({time.time() - t0:.0f}초{', 실패 ' + str(bad) if bad else ''})")

    stop = threading.Event()
    threads = run_load(sessions, base, queries, a.k, rec, stop)
    rounds, error = [], None
    try:
        time.sleep(a.warmup)
        for i in range(a.rounds):
            print(f"교체 {i + 1}/{a.rounds} …")
            r = rotate_once(admin, base, admin_pw, phrase, upload=upload if i == 0 else None)
            j = r["job"]
            print(f"  {r['job']['result']['from']} → {r['job']['result']['to']} · 교체 작업 "
                  f"{j['finished_at'] - j['created_at']:.1f}초 · 단계 {[s['name'] for s in j['steps']]}")
            if r["upload"]:
                print(f"  업로드 {r['upload']['doc_id']}: {r['upload']['status']} · 잠금 대기 관측 "
                      f"{r['upload']['waiting_seen']} · 토큰 {r['upload'].get('tokens')}")
            rounds.append(r)
        time.sleep(a.cooldown)
    except Exception as exc:
        error = f"{type(exc).__name__}: {exc}"
        print(f"중단: {error}")
    finally:
        stop.set()
        for t in threads:
            t.join(TIMEOUT)

    result = judge(rec.rows, baseline, scope, rounds, test_doc)
    out = config.OUT_DIR / "rekey" / f"load_test_{stamp}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({
        "settings": {k: v for k, v in vars(a).items()}, "chat_user": a.chat_user, "admin_user": a.admin_user,
        "start_version": start_version, "scope_size": None if scope is None else len(scope), "test_doc": test_doc,
        "error": error, "summary": result,
        "rounds": [{"job": r["job"], "upload": r["upload"], "prepare": r["prepare"],
                    "dry_run": {k: r["dry_run"].get(k) for k in ("from", "to", "rows_changed", "seconds")},
                    "finish": r["finish"], "prepare_dry_run_seconds": r["prepare_dry_run_seconds"]} for r in rounds],
        "requests": [{k: v for k, v in row.items()} for row in rec.rows],
    }, ensure_ascii=False, indent=1, default=str), encoding="utf-8")

    s = result
    print("\n결과 (교체 중 요청 = 교체 작업 시작~끝과 겹침, 커밋 걸침 = 커밋 전에 시작해 커밋 뒤에 끝남)")
    print(f"{'':12}{'요청':>8}{'실패':>8}{'문서 누락':>10}{'권한 밖':>8}")
    for name, g in (("전체", s), ("교체 중", s["in_rotation"]), ("커밋 걸침", s["span_commit"])):
        print(f"{name:12}{g['total']:>8}{g['failed']:>8}{g['missing']:>10}{g['out_of_scope']:>8}")
    print(f"참고: state 차이 {s['state_changed']}건 (LLM 답변에 따라 바뀔 수 있음), "
          f"테스트 문서가 결과에 낀 요청 {s['test_doc_in_results']}건")
    print("응답 시간(초): " + ", ".join(f"{k} p50 {v['p50']} / p95 {v['p95']} (n={v['n']})"
                                    for k, v in s["latency_seconds"].items()))
    ok = not error and s["failed"] == 0 and s["missing"] == 0 and s["out_of_scope"] == 0
    up = rounds[0]["upload"] if rounds and rounds[0]["upload"] else None
    if up:
        tk = up.get("tokens") or {}
        up_ok = up["status"] == "done" and tk.get("tokens", 0) > 0 and not tk.get("missing_in_token_map") \
            and not tk.get("not_active_key")
        print(f"업로드 확인: 잠금 대기 관측 {up['waiting_seen']} · 새 키 저장 {'정상' if up_ok else '확인 필요'} {tk}")
        ok = ok and up_ok
    print(f"판정: {'정상 (세 항목 0건)' if ok else '확인 필요'} · 기록: {out}")


if __name__ == "__main__":
    main()
