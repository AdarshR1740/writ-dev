# Shared helpers for deploy.sh and rollback.sh. Sourced on the VM, not run on its own.

RELEASES=/srv/writ/releases
CURRENT=/srv/writ/current
HEALTH_URL=https://writ-v1.duckdns.org/healthz
# The tests point these at a temporary folder and a local server. They are ignored unless WRIT_TEST=1, so a stray variable
# in the VM's shell cannot redirect a real deploy.
if [ "${WRIT_TEST:-}" = 1 ]; then
  RELEASES="${WRIT_RELEASES:-$RELEASES}"
  CURRENT="${WRIT_CURRENT:-$CURRENT}"
  HEALTH_URL="${WRIT_HEALTH_URL:-$HEALTH_URL}"
fi

mcp_installed() { systemctl --user cat writ-mcp >/dev/null 2>&1; }

restart_mcp() {
  mcp_installed || return 0
  systemctl --user restart writ-mcp && echo "Restarted the MCP server." || echo "The MCP server did not restart."
}

# True if the MCP server answers. Counts as healthy when it is not set up on this machine.
mcp_ok() {
  mcp_installed || return 0
  curl -fsS --max-time 5 http://127.0.0.1:3100/healthz >/dev/null 2>&1
}

# A release folder counts only if its web build finished. A deploy cut off mid-build (for example the ssh session dropped)
# can leave a folder without one; rollback must never switch to it.
release_built() { [ -f "$1/web/dist/index.html" ]; }

# Point /srv/writ/current at a release folder in one step.
switch_to() {
  ln -sfn "$1" "$CURRENT.new" && mv -T "$CURRENT.new" "$CURRENT"
}

# healthy <commit>: the site serves that commit's /healthz (deploy.sh writes the commit into it) and the MCP server answers.
# healthy ""      : the site's front page answers 200 and the MCP server answers (used after a rollback; old releases have no /healthz file).
# Tries for about 30 seconds, so a slow restart does not count as a failure.
healthy() {
  local want="${1:-}" i body url="$HEALTH_URL"
  [ -z "$want" ] && url="${HEALTH_URL%/healthz}/"
  for i in 1 2 3 4 5 6; do
    if body=$(curl -fsS --max-time 5 "$url" 2>/dev/null) && mcp_ok; then
      [ -z "$want" ] && return 0
      [ "$(printf '%s' "$body" | tr -d '[:space:]')" = "$want" ] && return 0
    fi
    sleep 5
  done
  return 1
}
