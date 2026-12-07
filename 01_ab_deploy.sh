#!/usr/bin/env bash
# ──────────────────────────────────────────────
# EC2 서버 A (앱): git pull → 의존성 설치 → 웹서버 재시작
# 사용법: bash deploy/01_deploy.sh [브랜치명]
# ──────────────────────────────────────────────
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_DIR"

BRANCH="${1:-develop}"
VENV=".venv"

echo "=========================================="
echo " 1. Git 최신 코드 가져오기 (${BRANCH})"
echo "=========================================="
STASHED=false
if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "로컬 변경사항 임시 저장 (git stash)..."
    git stash -u
    STASHED=true
fi

git fetch origin
git checkout "$BRANCH"
git pull origin "$BRANCH"

if [[ "$STASHED" == true ]]; then
    echo "로컬 변경사항 복원 (git stash pop)..."
    git stash pop || echo "⚠️  stash pop 충돌 — git stash list 로 확인하세요"
fi

if [[ -d "${VENV}" ]]; then
    echo "=========================================="
    echo " 2. 의존성 설치"
    echo "=========================================="
    source "${VENV}/bin/activate"
    pip install -r requirements.txt --quiet

    echo "=========================================="
    echo " 3. 웹서버 재시작"
    echo "=========================================="
    if pgrep -f "uvicorn service.app:app" > /dev/null; then
        echo "기존 uvicorn 프로세스 종료 중..."
        pkill -f "uvicorn service.app:app"
        sleep 2
    fi

    # certs/app.key·app.crt 가 있으면 HTTPS(8443), 없으면 기존대로 HTTP(8000)
    if [[ -f certs/app.key && -f certs/app.crt ]]; then
        nohup python -m uvicorn service.app:app \
            --host 0.0.0.0 --port 8443 \
            --ssl-keyfile certs/app.key --ssl-certfile certs/app.crt \
            > outputs/uvicorn.log 2>&1 &
        echo "HTTPS 모드: https://<앱 서버 주소>:8443"
    else
        nohup python -m uvicorn service.app:app \
            --host 0.0.0.0 --port 8000 \
            > outputs/uvicorn.log 2>&1 &
        echo "HTTP 모드 (certs/app.key 없음): http://<앱 서버 주소>:8000"
    fi

    echo "uvicorn 시작됨 (PID: $!)"
    echo "로그: outputs/uvicorn.log"
else
    echo "=========================================="
    echo " venv 없음 — 의존성 설치·웹서버 재시작 건너뜀 (DB 서버)"
    echo "=========================================="
fi

echo "=========================================="
echo " 배포 완료: $(date '+%Y-%m-%d %H:%M:%S')"
echo "=========================================="
