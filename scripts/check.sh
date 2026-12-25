#!/usr/bin/env bash
# Run the checks GitHub runs (.github/workflows/ci.yml) on this computer, before you push:
#   ./scripts/check.sh           everything
#   ./scripts/check.sh --quick   without the database and browser tests (no containers)
#
# The database and browser tests use their own temporary Supabase ("writ-check", ports 553xx). It is made new each time and
# removed at the end, so your local database ("writ-dev") is never touched. They need Docker, or Podman with its socket on.
# Not covered: CodeQL, and `npm ci` (the installed packages are used, so run `npm ci` yourself after a lockfile change).
set -uo pipefail
set -m   # each background job gets its own process group, so that stopping can reach everything it started
cd "$(dirname "$0")/.."
ROOT=$PWD
SB="npx -y supabase@2.122.1"   # keep in step with deploy/deploy.sh, dev.sh and .github/workflows/ci.yml
PROJECT=writ-check
E2E_PORT=5199

QUICK=0
case "${1:-}" in
  "") ;;
  --quick) QUICK=1 ;;
  *) echo "Usage: ./scripts/check.sh [--quick]"; exit 2 ;;
esac

for d in web mcp-server; do
  [ -d "$d/node_modules" ] || { echo "Run 'npm ci' in $d first."; exit 2; }
done

TMP=$(mktemp -d)
exec 9>"${XDG_RUNTIME_DIR:-/tmp}/writ-check-$(id -u).lock"
flock -n 9 || { echo "Another check is running. Wait for it to end."; rm -rf "$TMP"; exit 2; }

STACK=0
ENGINE=docker
FAILED=0
# Removes the temporary Supabase, found by its exact project label. (`supabase stop` cannot list containers with Podman 4.)
remove_stack() {
  local label="label=com.supabase.cli.project=$PROJECT" kind ids
  for kind in container volume network; do
    if [ "$kind" = container ]; then ids=$($ENGINE ps -aq --filter "$label") || return; else ids=$($ENGINE $kind ls -q --filter "$label") || return; fi
    # shellcheck disable=SC2086
    [ -z "$ids" ] || $ENGINE $kind rm -f $ids || return
  done
}
cleanup() {
  trap - EXIT
  trap '' INT TERM HUP   # a second Ctrl-C must not stop the clean-up
  # Everything the checks started goes first, so nothing makes a container after the clean-up.
  local group tries
  for group in $(jobs -p); do kill -TERM -- "-$group" 2>/dev/null; done
  for group in $(jobs -p); do
    tries=0
    while kill -0 -- "-$group" 2>/dev/null && [ $tries -lt 50 ]; do sleep 0.2; tries=$((tries + 1)); done
    kill -KILL -- "-$group" 2>/dev/null
  done
  if [ "$STACK" = 1 ]; then remove_stack >/dev/null || echo "The temporary database could not be removed. The next run tries again."; fi
  if [ "$FAILED" = 1 ]; then echo "Full logs: $TMP"; else rm -rf "$TMP"; fi
}
trap cleanup EXIT
trap 'echo "Stopped."; exit 130' INT TERM HUP

# step <name> <folder> <command...>: runs it, keeps the output in a log, and prints one line.
step() {
  local name=$1 dir=$2 start=$SECONDS; shift 2
  local log="$TMP/${name//[ \/]/-}.log"
  if (cd "$dir" && "$@") >"$log" 2>&1 9>&-; then
    printf '  pass  %-26s %ss\n' "$name" $((SECONDS - start))
  else
    printf '  FAIL  %-26s %ss\n' "$name" $((SECONDS - start))
    echo "$log" >> "$TMP/failed"
    return 1
  fi
}

web() {
  step "web lint" web npm run lint -- --deny-warnings &
  step "web types" web npm run typecheck &
  step "web tests" web npm test &
  step "web build" web npm run build &
  step "web audit" web npm audit --omit=dev --audit-level=high &
  wait
}
mcp() {
  step "mcp lint" mcp-server npm run lint -- --deny-warnings &
  step "mcp tests" mcp-server npm test &
  step "mcp audit" mcp-server npm audit --omit=dev --audit-level=high &
  wait
}
edge() {
  step "edge types" . bash -c 'deno check supabase/functions/*/index.ts'
  step "edge tests" . deno test --allow-env --allow-net=127.0.0.1,192.0.2.1 --allow-read=supabase/functions supabase/functions/
}

browser_tests() {
  local env url key
  env=$($SB --workdir "$TMP/stack" status -o env 2>/dev/null)
  url=$(sed -n 's/^API_URL=//p' <<<"$env" | tr -d '"')
  key=$(sed -n 's/^ANON_KEY=//p' <<<"$env" | tr -d '"')
  # These tests sign in and write data, so they may only ever reach the temporary database.
  [[ "$url" == http://127.0.0.1:55321 && -n "$key" ]] || { echo "Unexpected address for the temporary database: '$url'"; return 1; }
  # Only start once the API answers: until then every page would wait and fail.
  local since=$SECONDS
  until curl -fsS -m 5 -o /dev/null -H "apikey: $key" -H "Authorization: Bearer $key" "$url/rest/v1/profiles?limit=1"; do
    [ $((SECONDS - since)) -lt 90 ] || { echo "The API of the temporary database did not answer in 90s."; return 1; }
    sleep 1
  done
  echo "The API answered after $((SECONDS - since))s."
  # CI=1: never reuse a dev server that is already running, which could point at the cloud project.
  cd "$ROOT/web" && CI=1 E2E_PORT=$E2E_PORT VITE_CACHE_DIR=node_modules/.vite-check VITE_SUPABASE_URL=$url VITE_SUPABASE_ANON_KEY=$key npx playwright test
}
# A copy of supabase/ under another project name and other ports. Stops unless the copy really has them: with the old name, the
# next steps would use your own local database.
temporary_settings() {
  local config="$TMP/stack/supabase/config.toml"
  mkdir -p "$TMP/stack" && cp -r supabase "$TMP/stack/supabase" || return
  # Drop the link to the cloud project, and keep only its version numbers, so the tests use the same database version.
  if [ -d "$TMP/stack/supabase/.temp" ]; then find "$TMP/stack/supabase/.temp" -type f ! -name '*-version' -delete || return; fi
  sed -i.bak -E "s/^project_id = .*/project_id = \"$PROJECT\"/; s/^((shadow_)?port = )543/\1553/; s/^(inspector_port = ).*/\18093/" "$config" || return
  grep -qx "project_id = \"$PROJECT\"" "$config" || { echo "The project name was not changed."; return 1; }
  ! grep -E '^(shadow_)?port = 543' "$config"
}
containers() {
  step "database settings" . temporary_settings || return
  # Anything left by a run that was killed: the database must be new, or old data would hide a broken migration.
  step "database cleanup" . remove_stack || return
  step "database migrations" . $SB --workdir "$TMP/stack" start -x studio,imgproxy,logflare,vector,supavisor,realtime,storage-api,postgres-meta || return
  # Browser tests first. The database tests change the schema, which makes the API reconnect, and with Podman that can take
  # half a minute (the container's name is not found for a while). Browser tests started in that time fail.
  if ! step "browser tests (e2e)" . browser_tests; then
    # The containers are removed at the end, so keep what they said.
    local name
    for name in $($ENGINE ps -a --filter "label=com.supabase.cli.project=$PROJECT" --format '{{.Names}}'); do
      $ENGINE logs --timestamps "$name" >"$TMP/$name.log" 2>&1
    done
  fi
  step "database tests" . $SB --workdir "$TMP/stack" test db
}

HAVE_CONTAINERS=0
if [ "$QUICK" = 0 ]; then
  if docker info >/dev/null 2>&1; then
    HAVE_CONTAINERS=1
  elif command -v podman >/dev/null 2>&1 && [ -S "${XDG_RUNTIME_DIR:-}/podman/podman.sock" ]; then
    export DOCKER_HOST="unix://$XDG_RUNTIME_DIR/podman/podman.sock"
    ENGINE=podman
    HAVE_CONTAINERS=1
  fi
fi

echo "Checking $(git rev-parse --abbrev-ref HEAD) at $(git rev-parse --short HEAD)$([ -z "$(git status --porcelain)" ] || echo ' with uncommitted changes')..."
web </dev/null & mcp </dev/null & edge </dev/null &
if [ "$HAVE_CONTAINERS" = 1 ]; then STACK=1; containers </dev/null & fi
wait

if [ -s "$TMP/failed" ]; then
  FAILED=1
  while read -r log; do
    echo; echo "== $(basename "$log" .log) (last 40 lines)"; tail -n 40 "$log"
  done < "$TMP/failed"
  echo; echo "$(wc -l < "$TMP/failed") check(s) failed in ${SECONDS}s."
  exit 1
fi
if [ "$QUICK" = 1 ]; then echo "Quick checks passed in ${SECONDS}s. The database and browser tests were not run."; exit 0; fi
if [ "$HAVE_CONTAINERS" = 0 ]; then
  echo "The other checks passed, but the database and browser tests did NOT run: they need Docker, or Podman (systemctl --user start podman.socket)."
  exit 1
fi
echo "All checks passed in ${SECONDS}s."
