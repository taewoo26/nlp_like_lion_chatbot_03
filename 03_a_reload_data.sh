#!/usr/bin/env bash
# ──────────────────────────────────────────────
# EC2 서버 A (앱): 데이터 리셋 + 재적재
# 사용법: bash deploy/03_reload_data.sh [데이터파일]
# 기본값: data/holdout2/holdout2_labeled.jsonl
# ──────────────────────────────────────────────
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$REPO_DIR"

VENV=".venv"
DATA_FILE="${1:-data/holdout2/holdout2_labeled.jsonl}"

if [[ ! -f "$DATA_FILE" ]]; then
    echo "데이터 파일이 없습니다: $DATA_FILE"
    exit 1
fi

echo "=========================================="
echo " ⚠️  기존 데이터를 삭제하고 다시 적재합니다"
echo "    데이터: $DATA_FILE"
echo "=========================================="
read -r -p "계속하시겠습니까? (y/N) " confirm
if [[ "$confirm" != "y" && "$confirm" != "Y" ]]; then
    echo "취소됨."
    exit 0
fi

source "${VENV}/bin/activate"

echo "=========================================="
echo " 적재 시작: $(date '+%Y-%m-%d %H:%M:%S')"
echo "=========================================="
python -m starter.ingest --reset --data "$DATA_FILE"

echo "=========================================="
echo " 적재 완료: $(date '+%Y-%m-%d %H:%M:%S')"
echo "=========================================="
