#!/usr/bin/env bash
# Automated daily PostgreSQL backup for genMed (14-day retention + gzip integrity verification).
# Install on gandalf via cron: 30 3 * * * /home/rares/genmed-prod/backend/deploy/backup_postgres.sh >> /home/rares/genmed-backups/backup.log 2>&1
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-$HOME/genmed-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
CONTAINER="${PG_CONTAINER:-backend-postgres-1}"
PG_USER="${PG_USER:-genmed}"
PG_DB="${PG_DB:-genmed}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/genmed-${STAMP}.sql.gz"
TMP="${OUT}.tmp"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

DOCKER_BIN="docker"
if ! docker ps >/dev/null 2>&1; then
  DOCKER_BIN="sudo docker"
fi

echo "[$(date -u +%FT%TZ)] Starting Postgres backup from container ${CONTAINER} -> ${OUT}"
$DOCKER_BIN exec "$CONTAINER" pg_dump -U "$PG_USER" -d "$PG_DB" --no-owner --no-acl | gzip -9 > "$TMP"

# Verify archive integrity and non-empty dump
gzip -t "$TMP"
SIZE=$(wc -c < "$TMP" | tr -d ' ')
if [ "${SIZE:-0}" -lt 200 ]; then
  rm -f "$TMP"
  echo "[$(date -u +%FT%TZ)] ERROR: Backup file unexpectedly small (${SIZE} bytes)" >&2
  exit 1
fi

mv "$TMP" "$OUT"
chmod 600 "$OUT"

# Prune backups older than RETENTION_DAYS
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'genmed-*.sql.gz' -mtime +"$RETENTION_DAYS" -delete

echo "[$(date -u +%FT%TZ)] Backup OK: ${OUT} (${SIZE} bytes)"
