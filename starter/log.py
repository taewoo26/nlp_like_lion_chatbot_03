"""프로젝트 공통 로깅 설정. 서버·CLI 진입점에서 한 번 호출한다.

    from starter.log import setup_logging
    setup_logging()

이후 각 모듈에서는 logging.getLogger(__name__) 만 쓰면 된다.
"""
import contextvars
import logging
import os
from logging.handlers import RotatingFileHandler
from pathlib import Path

_CONFIGURED = False
_FMT = "%(levelname)-7s\t%(asctime)s\t[%(name)s]\t[%(request_id)s]\t%(message)s"
_DATEFMT = "%Y-%m-%d %H:%M:%S"
_LOG_DIR = Path(__file__).resolve().parent.parent / "outputs"
_LOG_FILE = _LOG_DIR / "app.log"
_MAX_BYTES = 5_000_000
_BACKUP_COUNT = 3

_request_id = contextvars.ContextVar("request_id", default="-")


def set_request_id(rid):
    _request_id.set(rid)


class _RequestIdFilter(logging.Filter):
    def filter(self, record):
        record.request_id = _request_id.get()
        return True


rid_filter = _RequestIdFilter()


def setup_logging():
    """루트 로거에 콘솔 + 파일 핸들러를 붙인다. 중복 호출해도 핸들러가 두 번 붙지 않는다."""
    global _CONFIGURED
    if _CONFIGURED:
        return
    _CONFIGURED = True

    level_name = (os.getenv("LOG_LEVEL") or "INFO").strip().upper()
    level = getattr(logging, level_name, logging.INFO)

    root = logging.getLogger()
    root.setLevel(level)

    fmt = logging.Formatter(_FMT, datefmt=_DATEFMT)

    console = logging.StreamHandler()
    console.setFormatter(fmt)
    console.addFilter(rid_filter)
    root.addHandler(console)

    try:
        _LOG_DIR.mkdir(parents=True, exist_ok=True)
        fh = RotatingFileHandler(_LOG_FILE, maxBytes=_MAX_BYTES, backupCount=_BACKUP_COUNT,
                                 encoding="utf-8", delay=True)
        fh.setFormatter(fmt)
        fh.addFilter(rid_filter)
        root.addHandler(fh)
    except OSError:
        pass
