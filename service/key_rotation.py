"""관리자 화면의 HMAC 키 교체 작업 (설계 문서 'HMAC 키 교체 설계안' 3단계 T13~T14). 엔드포인트는 service/app.py.

    status()                       → 키 번호 상태 + 최근 이력 + 진행 중 작업
    run_sync("prepare"|"dry_run"|"finish", actor)   → 짧은 단계는 요청 안에서 바로 실행
    start_apply(actor)             → 교체(apply)는 백그라운드 스레드. job_id 로 진행 상태를 조회
    get_job(job_id)

교체 엔진은 tools/rotate_hmac.py 를 그대로 부른다(CLI 와 같은 함수, 같은 이력 표 audit.key_rotation_log).
서버 프로세스 안에서 실행하는 이유:
  - prepare 가 키 파일에 새 키를 쓰면, 이 서버는 재시작 없이 그 키를 읽어 두 키를 함께 쓸 수 있다 (pii_pipeline.key_for).
  - finish 가 키 파일을 정리한 뒤 이 서버 메모리의 옛 키도 지운다 (pii_pipeline.forget_keys).
  옛 키는 finish 때 지운다. apply 직후에는 커밋 전에 시작한 질문이 옛 키로 끝날 수 있어 바로 지우지 않는다.
  finish 는 옛 번호(또는 번호 미정)로 진행 중인 질문(pii_pipeline.KeyLease)이 모두 끝날 때까지 최대
  FINISH_WAIT_SECONDS 기다리고, 넘으면 Busy(409)로 거절한다. finish 를 시작한 뒤 들어온 질문은 새 번호를 읽으므로 기다리지 않는다.
한 번에 한 단계만 실행한다(서버 안 잠금 + DB advisory lock). 서버 프로세스 1개를 가정한다 (워커 여러 개면 다시 설계).
권한 확인(is_admin)·2차 인증은 app.py 가 한 뒤 부른다. 확인 문구 비교는 여기서 한다.
"""
import logging
import secrets
import threading
import time

from starter import pii_pipeline
from tools import rotate_hmac

CONFIRM_PHRASE = "키 교체"
SYNC_STEPS = {"prepare": rotate_hmac.prepare, "dry_run": rotate_hmac.dry_run, "finish": rotate_hmac.finish}

_lock = threading.Lock()          # prepare·dry_run·apply·finish 가 겹치지 않게
_jobs: dict = {}                  # job_id → 상태 (서버 메모리, 재시작하면 사라짐. 영구 기록은 audit.key_rotation_log)
_MAX_JOBS = 20
FINISH_WAIT_SECONDS = 120         # 옛 키로 진행 중인 질문(LLM 응답 대기 포함)을 기다리는 최대 시간


class Busy(RuntimeError):
    """다른 키 교체 단계가 진행 중."""


def confirm_ok(phrase: str) -> bool:
    return (phrase or "").strip() == CONFIRM_PHRASE


def running_job():
    return next((j for j in _jobs.values() if j["status"] == "running"), None)


def status():
    out = rotate_hmac.status()
    try:
        out["history"] = rotate_hmac.history()
        out["history_error"] = None
    except Exception as exc:                               # 이력 표가 없어도(10_key_rotation_log.sql 미실행) 상태는 보여 준다
        out["history"] = []
        out["history_error"] = f"{type(exc).__name__}: {exc}"
    out["busy"] = _lock.locked()
    out["running_job"] = running_job()
    out["confirm_phrase"] = CONFIRM_PHRASE
    return out


def _active_version():
    return next(v["version"] for v in rotate_hmac.status()["versions"] if v["status"] == "active")


def wait_old_key_requests(timeout=None):
    """활성 번호가 아닌 키로 진행 중인 질문이 끝날 때까지 기다린다. 기다린 초를 돌려준다. 넘으면 Busy."""
    timeout = FINISH_WAIT_SECONDS if timeout is None else timeout
    waiting = pii_pipeline.leases_not_on(_active_version())   # 지금 있는 것만 기다린다 (새 질문은 새 번호를 읽음)
    t0 = time.time()
    while True:
        left = [x for x in waiting if pii_pipeline.lease_alive(x)]
        if not left:
            return time.time() - t0
        if time.time() - t0 >= timeout:
            raise Busy(f"옛 키로 진행 중인 질문 {len(left)}건이 {timeout:.0f}초 안에 끝나지 않았습니다. 잠시 후 다시 마무리하세요.")
        time.sleep(0.2)


def run_sync(step: str, actor: str):
    """prepare·dry_run·finish. 다른 단계가 진행 중이면 Busy. finish 는 옛 키로 진행 중인 질문을 먼저 기다린다."""
    fn = SYNC_STEPS[step]
    if not _lock.acquire(blocking=False):
        raise Busy("다른 키 교체 단계가 진행 중입니다.")
    try:
        if step != "finish":
            return fn(actor=actor)
        waited = wait_old_key_requests()
        result = fn(actor=actor)
        result.setdefault("seconds", {})["진행 중 질문 대기"] = round(waited, 3)
        return result
    finally:
        _lock.release()


def start_apply(actor: str):
    """교체를 백그라운드로 시작하고 작업 상태를 돌려준다. 다른 단계가 진행 중이면 Busy."""
    if not _lock.acquire(blocking=False):
        raise Busy("다른 키 교체 단계가 진행 중입니다.")
    job_id = secrets.token_hex(4)
    job = {"job_id": job_id, "kind": "apply", "actor": actor, "status": "running",
           "step": "시작", "steps": [], "created_at": time.time(), "finished_at": None,
           "result": None, "error": None}
    _jobs[job_id] = job
    for old in sorted(_jobs, key=lambda k: _jobs[k]["created_at"])[:-_MAX_JOBS]:
        _jobs.pop(old, None)
    try:
        threading.Thread(target=_run_apply, args=(job,), daemon=True, name=f"key-rotation-{job_id}").start()
    except Exception:
        _lock.release()
        job["status"] = "failed"
        raise
    return dict(job)


def _run_apply(job):
    def progress(step):
        now = time.time()
        if job["steps"]:
            job["steps"][-1]["ended_at"] = now
        job["steps"].append({"name": step, "started_at": now, "ended_at": None})
        job["step"] = step

    try:
        job["result"] = rotate_hmac.apply(actor=job["actor"], progress=progress)
        job["status"] = "done"
        job["step"] = "교체 완료"
    except Exception as exc:
        logging.exception("키 교체 실패 (job_id=%s)", job["job_id"])
        job["status"] = "failed"
        job["error"] = f"{type(exc).__name__}: {exc}"
        job["step"] = "실패 (롤백됨)"
    finally:
        now = time.time()
        if job["steps"] and job["steps"][-1]["ended_at"] is None:
            job["steps"][-1]["ended_at"] = now
        job["finished_at"] = now
        _lock.release()


def get_job(job_id: str):
    job = _jobs.get(job_id)
    return dict(job) if job else None
