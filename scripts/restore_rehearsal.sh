#!/usr/bin/env bash
set -euo pipefail
: "${RESTORE_DATABASE_URL:?Set RESTORE_DATABASE_URL to a blank disposable PostgreSQL database}"
: "${RESTORE_CONFIRM:?Set RESTORE_CONFIRM=I_UNDERSTAND_THIS_IS_DISPOSABLE}"
: "${BACKUP_FILE:?Set BACKUP_FILE to a provider-generated custom-format backup}"
[[ "$RESTORE_CONFIRM" == "I_UNDERSTAND_THIS_IS_DISPOSABLE" ]] || { echo "Refusing restore without disposable confirmation." >&2; exit 2; }
[[ -s "$BACKUP_FILE" ]] || { echo "Backup missing or empty." >&2; exit 2; }
command -v pg_restore >/dev/null && command -v psql >/dev/null || { echo "Install PostgreSQL client tools." >&2; exit 2; }
echo "Checking backup archive..."
pg_restore --list "$BACKUP_FILE" >/dev/null
echo "Restoring only into the explicitly confirmed blank disposable database..."
pg_restore --exit-on-error --no-owner --no-privileges --dbname "$RESTORE_DATABASE_URL" "$BACKUP_FILE"
count="$(psql "$RESTORE_DATABASE_URL" -X -A -t -v ON_ERROR_STOP=1 -c "select count(*) from pg_catalog.pg_tables where schemaname='public'")"
[[ "$count" =~ ^[0-9]+$ ]] && (( count > 0 )) || { echo "No public tables detected after restore." >&2; exit 1; }
echo "PASS: archive parsed, restore completed, public_tables=$count"
echo "Application row counts, Auth, Storage, RLS and two-user login checks remain mandatory."
