#!/usr/bin/env bash
# ──────────────────────────────────────────────
# EC2 서버 B (DB): Docker 볼륨 삭제 → DB 컨테이너 재생성
# 사용법: bash deploy/02_reset_db.sh
# ──────────────────────────────────────────────
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_DIR"

PROJECT="pii_starter"
COMPOSE_FILE="infra/compose.yaml"
COMPOSE_ARGS=(-f "$COMPOSE_FILE")
if [[ -f certs/db.key && -f certs/db.crt ]]; then      # DB 연결 암호화 (infra/https_setup.md)
    COMPOSE_ARGS+=(-f infra/compose.ssl.yaml)
fi
ENV_FILE=".env"

echo "=========================================="
echo " ⚠️  DB 볼륨을 삭제하고 다시 만듭니다"
echo "    모든 데이터가 사라집니다!"
echo "=========================================="
read -r -p "계속하시겠습니까? (y/N) " confirm
if [[ "$confirm" != "y" && "$confirm" != "Y" ]]; then
    echo "취소됨."
    exit 0
fi

echo "=========================================="
echo " 1. 컨테이너 + 볼륨 삭제"
echo "=========================================="
docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" down -v

echo "=========================================="
echo " 2. DB 컨테이너 재생성 (스키마·계정 초기화)"
echo "=========================================="
docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" up -d --wait

echo "=========================================="
echo " 3. 추가 권한 스크립트 실행"
echo "=========================================="
docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" \
    exec -T db bash /docker-entrypoint-initdb.d/06_grants.sh
docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" \
    exec -T db bash /docker-entrypoint-initdb.d/08_admin_grants.sh

echo "=========================================="
echo " DB 초기화 완료: $(date '+%Y-%m-%d %H:%M:%S')"
echo "=========================================="
