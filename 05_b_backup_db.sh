#!/usr/bin/env bash
# ──────────────────────────────────────────────
# EC2 서버 B (DB): pg_dump로 DB 백업
# 사용법: bash deploy/05_backup_db.sh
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
BACKUP_DIR="backups"
TIMESTAMP=$(date '+%Y%m%d_%H%M%S')
BACKUP_FILE="${BACKUP_DIR}/pii_rag_${TIMESTAMP}.sql.gz"

# .env에서 DB 정보 읽기
DB_USER=$(grep -E "^POSTGRES_USER=" "$ENV_FILE" | cut -d= -f2 | tr -d '[:space:]')
DB_NAME=$(grep -E "^POSTGRES_DB=" "$ENV_FILE" | cut -d= -f2 | tr -d '[:space:]')
DB_USER="${DB_USER:-admin}"
DB_NAME="${DB_NAME:-pii_rag}"

mkdir -p "$BACKUP_DIR"

echo "=========================================="
echo " DB 백업 시작"
echo " DB: ${DB_NAME} (user: ${DB_USER})"
echo " 저장: ${BACKUP_FILE}"
echo "=========================================="

docker compose -p "$PROJECT" --env-file "$ENV_FILE" "${COMPOSE_ARGS[@]}" \
    exec -T db pg_dump -U "$DB_USER" "$DB_NAME" \
    | gzip > "$BACKUP_FILE"

SIZE=$(du -h "$BACKUP_FILE" | cut -f1)
echo "=========================================="
echo " 백업 완료: ${BACKUP_FILE} (${SIZE})"
echo " $(date '+%Y-%m-%d %H:%M:%S')"
echo "=========================================="

# 30일 이상 된 백업 정리
OLD_COUNT=$(find "$BACKUP_DIR" -name "pii_rag_*.sql.gz" -mtime +30 | wc -l)
if [[ "$OLD_COUNT" -gt 0 ]]; then
    echo " 30일 이상 된 백업 ${OLD_COUNT}건 삭제"
    find "$BACKUP_DIR" -name "pii_rag_*.sql.gz" -mtime +30 -delete
fi
