#!/usr/bin/env bash
# Deploy / sync sprints/{backend,web,content-v2} onto narsil and bring up Docker Compose.
set -euo pipefail

HOST="${1:-narsil}"
REMOTE_DIR="${2:-~/genmed-prod}"
SPRINTS_DIR="$(cd "$(dirname "$0")/../.." && pwd)"

echo "1/3 Syncing legal-scrubbed backend, web, and content-v2 to ${HOST}:${REMOTE_DIR}..."
ssh "$HOST" "mkdir -p ${REMOTE_DIR}/backend ${REMOTE_DIR}/web ${REMOTE_DIR}/content-v2"
rsync -az --delete --exclude '.venv' --exclude '__pycache__' --exclude '*.db*' --exclude '.env' \
  "${SPRINTS_DIR}/backend/" "${HOST}:${REMOTE_DIR}/backend/"
rsync -az --delete "${SPRINTS_DIR}/web/" "${HOST}:${REMOTE_DIR}/web/"
rsync -az --delete "${SPRINTS_DIR}/content-v2/" "${HOST}:${REMOTE_DIR}/content-v2/"

echo "2/3 Checking .env on ${HOST}..."
ssh "$HOST" "test -f ${REMOTE_DIR}/backend/.env || cp ${REMOTE_DIR}/backend/.env.example ${REMOTE_DIR}/backend/.env"

echo "3/3 Building and starting containers on ${HOST}..."
ssh "$HOST" "cd ${REMOTE_DIR}/backend && docker compose up -d --build && docker compose ps"
