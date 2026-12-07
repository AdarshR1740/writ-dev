#!/usr/bin/env bash
# Restore a backup into a throwaway Postgres container and show row counts. Run on your own machine, not on the VM.
# Usage: ./deploy/restore-test.sh path/to/writ-YYYYMMDDTHHMMSSZ.dump.gpg
# It needs docker or podman, and the PRIVATE gpg key in your keyring (gpg asks for the passphrase). Nothing leaves your machine.
set -euo pipefail

FILE="${1:?Usage: restore-test.sh <backup file>}"
[ -r "$FILE" ] || { echo "Cannot read $FILE."; exit 1; }
CT=$(command -v docker || command -v podman || true)
[ -n "$CT" ] || { echo "Neither docker nor podman is installed."; exit 1; }
PG_IMAGE="${PG_IMAGE:-docker.io/library/postgres:17}"

umask 077
TMP=$(mktemp -d)
NAME="writ-restore-test-$$"
cleanup() { $CT rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

echo "Decrypting..."
gpg --batch --yes --output "$TMP/dump" --decrypt "$FILE"

echo "Starting a throwaway database..."
$CT run -d --name "$NAME" -e POSTGRES_PASSWORD=restore-test "$PG_IMAGE" >/dev/null
for _ in $(seq 1 30); do $CT exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
$CT exec "$NAME" pg_isready -U postgres >/dev/null

# The backup refers to the roles Supabase creates. A plain Postgres has none, so make empty ones.
$CT exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -q <<'SQL'
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create role supabase_auth_admin nologin; create role authenticator nologin;
create schema if not exists extensions; create extension if not exists pgcrypto with schema extensions;
SQL

echo "Restoring..."
$CT exec -i "$NAME" pg_restore -U postgres -d postgres --no-owner --no-privileges < "$TMP/dump" 2> "$TMP/errors" || true
# A fresh Postgres already has a `public` schema, so the dump's CREATE SCHEMA public always complains once. That one is expected.
real=$(grep -i 'error' "$TMP/errors" | grep -viE 'schema "public" already exists|errors ignored on restore: 1$' | grep -c . || true)
if [ "$real" -gt 0 ]; then echo "Unexpected restore errors:"; grep -i 'error' "$TMP/errors" | head -n 15; fi

echo
echo "Row counts (exact):"
$CT exec -i "$NAME" psql -U postgres -At -F ' ' -c \
  "select table_schema||'.'||table_name, (xpath('/row/c/text()', query_to_xml(format('select count(*) c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema in ('public','auth') and table_type='BASE TABLE' order by 1" \
  | sed 's/^/  /'
echo
if [ "$real" = 0 ]; then echo "Restore finished with no unexpected errors."; else echo "Restore had $real unexpected error lines. Read them above."; exit 1; fi
