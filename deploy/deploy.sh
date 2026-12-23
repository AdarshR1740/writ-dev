#!/usr/bin/env bash
# Run from your machine: ./deploy/deploy.sh user@host. It (1) checks for database migrations and, with your yes, backs up and applies
# them, and deploys the AI (edge) functions, then (2) updates /srv/writ on the VM to origin/main, builds the web app and the MCP server, and switches over only if the
# build and its tests pass, then (3) checks the new release is live and rolls back to the last one if not.
# On the VM it runs steps 2 and 3 only. Nothing runs by itself: this costs nothing until you start it.
set -euo pipefail

SB="npx -y supabase@2.122.1"   # keep in step with scripts/ and .github/workflows/ci.yml
BRANCH="${WRIT_BRANCH:-main}"
[[ "$BRANCH" =~ ^[A-Za-z0-9._/-]+$ ]] || { echo "WRIT_BRANCH has characters a branch name should not have."; exit 1; }

# The database and the edge functions are updated from this checkout, so it must be exactly what the VM will serve.
check_checkout() {
  cd "$(dirname "$0")/.."
  git fetch --quiet origin "$BRANCH"
  if [ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$BRANCH")" ]; then
    echo "This checkout is not at origin/$BRANCH, so its migrations and functions may differ from what the VM will serve."
    echo "Check out and pull $BRANCH first."
    exit 1
  fi
  if [ -n "$(git status --porcelain --untracked-files=all supabase/migrations supabase/functions)" ]; then
    echo "supabase/migrations or supabase/functions has uncommitted or untracked files. Commit and merge them first: the VM serves only what is on origin/$BRANCH."
    exit 1
  fi
}

# Step 1, on your machine: migrations first, deploy second (a migration must work with the old app too; see docs/hosting.md).
migrate_step() {
  [ "${WRIT_SKIP_MIGRATE:-}" = 1 ] && { echo "Skipping the migration check (WRIT_SKIP_MIGRATE=1)."; return 0; }
  echo "Checking for database migrations..."
  local out
  if ! out=$($SB db push --linked --dry-run 2>&1); then
    echo "$out"
    echo "Could not check the migrations. Link the project first (supabase link), then run this again."
    exit 1
  fi
  if printf '%s' "$out" | grep -qi "up to date"; then echo "No pending migrations."; return 0; fi
  echo "$out"
  if ! command -v docker >/dev/null 2>&1 && ! command -v podman >/dev/null 2>&1; then
    echo "The safety copy needs Docker or Podman (the Supabase CLI runs pg_dump in a container), and neither is installed here."
    echo "Install one, or make the copy another way and run again. Nothing was changed."
    exit 1
  fi
  read -r -p "Make a safety copy of the database, then apply these migrations? Type yes: " answer || answer=""
  [ "$answer" = yes ] || { echo "Not applied. Deploy stopped."; exit 1; }
  local stamp dir
  stamp=$(date +%Y%m%d-%H%M%S)
  dir="backups/pre-migrate-$stamp"   # backups/ is git-ignored; the files hold real data, so keep them private
  umask 077   # the copy holds real data: readable by you only (on a Windows drive under WSL modes are ignored, so keep the repo on the Linux disk or move the copy)
  mkdir -p "$dir"
  $SB db dump --linked -f "$dir/schema.sql"
  $SB db dump --linked --data-only -f "$dir/data.sql"
  echo "Safety copy saved in $dir."
  $SB db push --linked
}

# After the migrations and before the web app, so the new pages never ask for an AI step that is not there yet.
functions_step() {
  [ "${WRIT_SKIP_FUNCTIONS:-}" = 1 ] && { echo "Skipping the AI functions (WRIT_SKIP_FUNCTIONS=1)."; return 0; }
  local names
  names=$(git ls-files 'supabase/functions/*/index.ts' | cut -d/ -f3 | grep -v '^_' | sort | tr '\n' ' ')   # only what git has
  echo "Deploying the AI functions: $names"
  # shellcheck disable=SC2086
  if ! $SB functions deploy $names --use-api; then
    echo "The AI functions were not deployed, so the deploy stopped. The web app is unchanged. Run this again."
    exit 1
  fi
}

# From your machine: step 1, then update the VM's clone (so this script and the Caddyfile are current) and run steps 2 and 3 there.
if [ "${1:-}" ]; then
  if [ "${WRIT_SKIP_MIGRATE:-}" != 1 ] || [ "${WRIT_SKIP_FUNCTIONS:-}" != 1 ]; then check_checkout; fi
  migrate_step
  functions_step
  exec ssh -- "$1" "git -C /srv/writ/repo pull --quiet --ff-only && WRIT_BRANCH=$BRANCH bash /srv/writ/repo/deploy/deploy.sh"
fi

# shellcheck source=deploy/lib.sh
. "$(dirname "$0")/lib.sh"
REPO=/srv/writ/repo
[ "${WRIT_TEST:-}" = 1 ] && REPO="${WRIT_REPO:-$REPO}"   # tests only, like the overrides in lib.sh

cd "$REPO"
git fetch --quiet origin "$BRANCH"
NEW=$(git rev-parse "origin/$BRANCH")
OLD=""
[ -L "$CURRENT" ] && OLD=$(basename "$(readlink -f "$CURRENT")")
if [ "$NEW" = "$OLD" ]; then echo "Already on ${NEW:0:7}."; exit 0; fi

DIR="$RELEASES/$NEW"
rm -rf "$DIR"
git worktree prune
git worktree add --detach "$DIR" "$NEW" >/dev/null
cleanup_failed() {
  if [ -n "$OLD" ]; then echo "Deploy failed; still serving ${OLD:0:7}."; else echo "Deploy failed; nothing is being served yet."; fi
  git worktree remove --force "$DIR" 2>/dev/null || true
}
trap cleanup_failed ERR
# A dropped ssh session or Ctrl-C does not fire ERR: clean up the half-built folder here, then stop.
trap 'cleanup_failed; exit 1' HUP INT TERM

echo "Building ${NEW:0:7}..."
( cd "$DIR/web" && npm ci --no-audit --no-fund && npm test && npm run build )
( cd "$DIR/mcp-server" && npm ci --no-audit --no-fund && npm test )
# The health check reads this file: it must answer with the commit that was just built.
printf '%s\n' "$NEW" > "$DIR/web/dist/healthz"

# From here the folder is about to be served: a signal must not remove it. (ERR stays until the switch has happened.)
trap - HUP INT TERM
switch_to "$DIR"
trap - ERR
restart_mcp

echo "Checking that ${NEW:0:7} is live..."
if ! healthy "$NEW"; then
  echo "Health check failed for ${NEW:0:7} ($HEALTH_URL)."
  if [ -n "$OLD" ] && [ -d "$RELEASES/$OLD" ]; then
    switch_to "$RELEASES/$OLD"
    restart_mcp
    git worktree remove --force "$DIR" 2>/dev/null || true
    if healthy ""; then echo "Rolled back to ${OLD:0:7}, which is answering."; else echo "Rolled back to ${OLD:0:7}, but it is NOT answering. Check by hand (docs/reference/runbook.md)."; fi
  else
    echo "There is no earlier release to go back to. Check by hand (docs/reference/runbook.md)."
  fi
  echo "A database migration is not rolled back by this."
  exit 1
fi

# Keep the last 3 releases for rollback (deploy/rollback.sh).
SERVING=$(readlink -f "$CURRENT")
ls -1dt "$RELEASES"/*/ | tail -n +4 | while read -r d; do
  [ "$(readlink -f "$d")" = "$SERVING" ] || git worktree remove --force "$d" 2>/dev/null || true
done
echo "Now serving ${NEW:0:7}."
