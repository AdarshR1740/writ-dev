#!/usr/bin/env bash
# Daily erase of accounts whose 30 days are over (docs/specs/account-deletion.md, docs/reference/runbook.md).
# It calls the database function erase_due_accounts() and prints how many accounts it erased.
# Runs on the VM from a systemd timer. Settings come from /srv/writ/backup.env (mode 600, never in git).
# psql runs in a container, so the VM needs no Postgres install. Nothing here prints a secret.
set -euo pipefail

ENV_FILE="${WRIT_BACKUP_ENV:-/srv/writ/backup.env}"
[ -r "$ENV_FILE" ] || { echo "No settings file at $ENV_FILE."; exit 1; }
[ "$(stat -c '%a %U' "$ENV_FILE")" = "600 $(id -un)" ] || { echo "$ENV_FILE must be mode 600 and owned by $(id -un)."; exit 1; }
# shellcheck disable=SC1090
set -a; . "$ENV_FILE"; set +a

: "${DATABASE_URL:?DATABASE_URL is not set}"
PG_IMAGE="${PG_IMAGE:-docker.io/library/postgres:17}"
CT=$(command -v docker || command -v podman || true)
[ -n "$CT" ] || { echo "Neither docker nor podman is installed."; exit 1; }

# DATABASE_URL goes in as an environment variable, not on the command line.
count=$("$CT" run --rm -e DATABASE_URL "$PG_IMAGE" sh -c 'psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tA -c "select public.erase_due_accounts()"')
echo "Erased accounts: $count"
