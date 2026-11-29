#!/usr/bin/env bash
set -euo pipefail
BACKUP_FILE="$1"
[ -f "${BACKUP_FILE}.sha256" ] && sha256sum -c "${BACKUP_FILE}.sha256"
gunzip -c "$BACKUP_FILE" | docker compose exec -T postgres psql -U "${POSTGRES_USER:-routesphere}" -d "${POSTGRES_DB:-routesphere}"
echo "Restore complete: $BACKUP_FILE"
