#!/usr/bin/env bash
# ──────────────────────────────────────────────
# EC2 서버 A (앱): 배포 후 상태 확인
# 사용법: bash deploy/04_health_check.sh
# ──────────────────────────────────────────────
set -uo pipefail

APP_HOST="${APP_HOST:-127.0.0.1}"
APP_PORT="${APP_PORT:-8000}"
DB_HOST="${DB_HOST:-}"
DB_PORT="${DB_PORT:-5432}"

PASS=0
FAIL=0

check() {
    local name="$1"
    local result="$2"
    if [[ "$result" == "OK" ]]; then
        echo "  [OK]   $name"
        ((PASS++))
    else
        echo "  [FAIL] $name — $result"
        ((FAIL++))
    fi
}

echo "=========================================="
echo " 상태 확인: $(date '+%Y-%m-%d %H:%M:%S')"
echo "=========================================="

# 1. 웹서버
echo ""
echo "--- 웹서버 ---"
if curl -sf "http://${APP_HOST}:${APP_PORT}/api/health" > /dev/null 2>&1; then
    HEALTH=$(curl -sf "http://${APP_HOST}:${APP_PORT}/api/health")
    check "웹서버 응답" "OK"
    echo "         $HEALTH"
else
    check "웹서버 응답" "http://${APP_HOST}:${APP_PORT} 연결 실패"
fi

if pgrep -f "uvicorn service.app:app" > /dev/null; then
    PID=$(pgrep -f "uvicorn service.app:app" | head -1)
    check "uvicorn 프로세스" "OK"
    echo "         PID: $PID"
else
    check "uvicorn 프로세스" "실행 중이 아님"
fi

# 2. DB 연결
echo ""
echo "--- DB (서버 B) ---"
if [[ -z "$DB_HOST" ]]; then
    # .env에서 읽기 시도
    REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
    if [[ -f "$REPO_DIR/.env" ]]; then
        DB_HOST=$(grep -E "^DB_HOST=" "$REPO_DIR/.env" | cut -d= -f2 | tr -d '[:space:]')
        DB_PORT=$(grep -E "^DB_PORT=" "$REPO_DIR/.env" | cut -d= -f2 | tr -d '[:space:]')
        DB_PORT="${DB_PORT:-5432}"
    fi
fi

if [[ -n "$DB_HOST" ]]; then
    if pg_isready -h "$DB_HOST" -p "$DB_PORT" > /dev/null 2>&1; then
        check "DB 연결 ($DB_HOST:$DB_PORT)" "OK"
    else
        check "DB 연결 ($DB_HOST:$DB_PORT)" "연결 실패"
    fi
else
    check "DB 연결" "DB_HOST가 설정되지 않음 (.env 또는 환경변수)"
fi

# 3. 시스템 리소스
echo ""
echo "--- 시스템 ---"
DISK_USAGE=$(df -h / | awk 'NR==2 {print $5 " 사용 (" $4 " 남음)"}')
MEM_USAGE=$(free -h | awk '/^Mem:/ {print $3 "/" $2 " 사용"}')
check "디스크" "OK"
echo "         $DISK_USAGE"
check "메모리" "OK"
echo "         $MEM_USAGE"

# 결과 요약
echo ""
echo "=========================================="
echo " 결과: OK ${PASS}건 / FAIL ${FAIL}건"
echo "=========================================="

[[ "$FAIL" -eq 0 ]] || exit 1
