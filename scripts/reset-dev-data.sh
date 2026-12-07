#!/usr/bin/env bash
# Wipe the LOCAL development database and rebuild it: every migration, then supabase/seed.sql.
# Only ever touches the local Supabase in Docker (the one scripts/dev.sh starts). It cannot reach your cloud project:
# `db reset --local` has no way to name a hosted database, and the script stops if the local stack is not running.
#
# Needs: Docker Desktop (running) and the local stack from scripts/dev.sh (or `npx supabase start`).
set -euo pipefail
cd "$(dirname "$0")/.."

docker info >/dev/null 2>&1 || { echo "Start Docker Desktop first, then run this again."; exit 1; }
SB="npx -y supabase@2.122.1"
$SB status >/dev/null 2>&1 || { echo "The local Supabase is not running. Start it with ./scripts/dev.sh (or: $SB start), then run this again."; exit 1; }

echo "This deletes ALL data in the local development database, then reapplies the migrations and supabase/seed.sql."
read -r -p "Type reset to go on: " answer
[ "$answer" = "reset" ] || { echo "Nothing was changed."; exit 1; }

$SB db reset --local
echo "Done. Sign in with dev@writ.test / dev-password-1"
