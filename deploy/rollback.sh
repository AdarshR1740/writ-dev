#!/usr/bin/env bash
# Go back to an earlier release. From your machine: ./deploy/rollback.sh user@host [commit]
# With no commit it goes to the newest release that is not the one being served. On the VM, run it without the host.
# It switches /srv/writ/current, restarts the MCP server and checks the site answers. It does not touch the database.
set -euo pipefail

# A commit is hex only (4 to 40 characters). Anything else is refused before it reaches a shell or a glob.
check_commit() { [ -z "${1:-}" ] || [[ "$1" =~ ^[0-9a-f]{4,40}$ ]] || { echo "The commit must be 4 to 40 hex characters."; exit 1; }; }

# On the VM the releases folder exists, so the first argument is a commit. On your machine it is a host.
if [ -z "${WRIT_ON_VM:-}" ] && [ ! -d /srv/writ/releases ] && [ "${1:-}" ]; then
  check_commit "${2:-}"
  exec ssh -- "$1" "WRIT_ON_VM=1 bash /srv/writ/repo/deploy/rollback.sh ${2:-}"
fi

# shellcheck source=deploy/lib.sh
. "$(dirname "$0")/lib.sh"
check_commit "${1:-}"
WANT="${1:-}"   # on the VM the commit is the first argument; it may be a short prefix

SERVING=$(readlink -f "$CURRENT")
echo "Serving now: $(basename "$SERVING" | cut -c1-7)"
echo "Releases kept (newest first):"
{ ls -1dt "$RELEASES"/*/ 2>/dev/null || true; } | while read -r d; do echo "  $(basename "$d" | cut -c1-7)  $(basename "$d")"; done

TARGET=""
if [ -n "$WANT" ]; then
  matches=$(ls -1d "$RELEASES/$WANT"*/ 2>/dev/null || true)
  [ "$(printf '%s\n' "$matches" | grep -c .)" = 1 ] || { echo "\"$WANT\" does not match exactly one release."; exit 1; }
  TARGET=$(readlink -f "$matches")
  release_built "$TARGET" || { echo "That release has no finished build, so it cannot be served."; exit 1; }
else
  # The newest release that is not being served and has a finished build.
  TARGET=$({ ls -1dt "$RELEASES"/*/ 2>/dev/null || true; } | while read -r d; do
    [ "$(readlink -f "$d")" = "$SERVING" ] || ! release_built "$d" || { echo "$(readlink -f "$d")"; break; }
  done)
fi
[ -n "$TARGET" ] || { echo "There is no other release to go back to."; exit 1; }
[ "$TARGET" != "$SERVING" ] || { echo "That release is already being served."; exit 1; }

echo "Going back to $(basename "$TARGET" | cut -c1-7)..."
switch_to "$TARGET"
restart_mcp
if healthy ""; then echo "Now serving $(basename "$TARGET" | cut -c1-7) and it answers."; else echo "Switched, but the site or the MCP server is NOT answering. See docs/reference/runbook.md."; exit 1; fi
echo "A database migration is not rolled back by this."
