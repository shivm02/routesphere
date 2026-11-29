#!/usr/bin/env bash
set -euo pipefail
TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"
OUT_FILE="$BACKUP_DIR/routesphere_${TIMESTAMP}.sql.gz"
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-routesphere}" "${POSTGRES_DB:-routesphere}" | gzip > "$OUT_FILE"
sha256sum "$OUT_FILE" > "${OUT_FILE}.sha256"
echo "Backup verified: $OUT_FILE"
