#!/usr/bin/env bash
# Daily backup script for Directus PostgreSQL database & uploads volume.
# MUST be executed on the Swarm node hosting pbjt-cms_postgres & pbjt-cms_directus_uploads (swarm-worker-1).
set -euo pipefail
umask 077

readonly BACKUP_DIR="/opt/cms-pbjt/backups"
readonly ENV_FILE="/opt/cms-pbjt/.env"
readonly RETENTION_DAYS=14
readonly POSTGRES_SERVICE_FILTER="name=pbjt-cms_postgres"
readonly UPLOADS_VOLUME="pbjt-cms_directus_uploads"

TIMESTAMP="$(date +"%Y%m%d_%H%M%S")"
DB_USER="pbjt_cms_user"
DB_NAME="pbjt_directus"

# Load DB credentials from .env when available on host; fall back to defaults
if [ -f "$ENV_FILE" ]; then
  ENV_USER=$(grep -E '^DIRECTUS_DB_USER=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true)
  ENV_NAME=$(grep -E '^DIRECTUS_DB_NAME=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true)
  if [ -n "$ENV_USER" ]; then DB_USER="$ENV_USER"; fi
  if [ -n "$ENV_NAME" ]; then DB_NAME="$ENV_NAME"; fi
fi

mkdir -p "$BACKUP_DIR"

PG_CONTAINER=$(docker ps -qf "$POSTGRES_SERVICE_FILTER" | head -n 1)
if [ -z "$PG_CONTAINER" ]; then
  echo "[ERROR] Container matching '$POSTGRES_SERVICE_FILTER' not found on $(hostname). Run this script on swarm-worker-1." >&2
  exit 1
fi

DB_TMP="${BACKUP_DIR}/.db_${TIMESTAMP}.sql.gz.tmp"
DB_DEST="${BACKUP_DIR}/db_${TIMESTAMP}.sql.gz"
UPLOADS_TMP_NAME=".uploads_${TIMESTAMP}.tar.gz.tmp"
UPLOADS_TMP="${BACKUP_DIR}/${UPLOADS_TMP_NAME}"
UPLOADS_DEST="${BACKUP_DIR}/uploads_${TIMESTAMP}.tar.gz"

cleanup_tmp() {
  rm -f "$DB_TMP" "$UPLOADS_TMP"
}
trap cleanup_tmp EXIT

# 1. Dump PostgreSQL database and validate archive integrity before promoting
docker exec "$PG_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists | gzip -c > "$DB_TMP"
if [ ! -s "$DB_TMP" ] || ! gzip -t "$DB_TMP"; then
  echo "[ERROR] PostgreSQL dump verification failed." >&2
  exit 1
fi
mv "$DB_TMP" "$DB_DEST"

# 2. Archive Directus uploads volume via read-only mount (works regardless of Docker data-root path)
docker run --rm \
  -v "${UPLOADS_VOLUME}:/source:ro" \
  -v "${BACKUP_DIR}:/backup" \
  alpine:3.20 tar -czf "/backup/${UPLOADS_TMP_NAME}" -C /source .
if [ ! -s "$UPLOADS_TMP" ] || ! gzip -t "$UPLOADS_TMP"; then
  echo "[ERROR] Directus uploads archive verification failed." >&2
  exit 1
fi
mv "$UPLOADS_TMP" "$UPLOADS_DEST"

# 3. Only prune old backups after both new backups pass verification
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'db_*.sql.gz' -o -name 'uploads_*.tar.gz' \) -mtime +"$RETENTION_DAYS" -delete

echo "[OK] Backup verified & completed (${TIMESTAMP}):"
echo "     - DB     : ${DB_DEST}"
echo "     - Uploads: ${UPLOADS_DEST}"
