#!/usr/bin/env bash
# Daily encrypted backup of the hosted database. Runs on the VM from a systemd timer (docs/reference/backup.md).
# It dumps the `public` and `auth` schemas with pg_dump (run in a container, so the VM needs no Postgres install), encrypts the dump
# with the PUBLIC key of a gpg key pair (the private half is never on the VM), and sends the file to up to two places:
#   - an Oracle Object Storage bucket, through a pre-authenticated write URL (curl, no extra tools)
#   - a private GitHub repo (the last KEEP_GIT files, history squashed so the repo does not grow)
# Settings come from /srv/writ/backup.env (mode 600, never in git). Nothing here prints a secret.
set -euo pipefail

ENV_FILE="${WRIT_BACKUP_ENV:-/srv/writ/backup.env}"
[ -r "$ENV_FILE" ] || { echo "No settings file at $ENV_FILE."; exit 1; }
# The file is read as shell code, so it must be owned by this user and closed to everyone else.
[ "$(stat -c '%a %U' "$ENV_FILE")" = "600 $(id -un)" ] || { echo "$ENV_FILE must be mode 600 and owned by $(id -un)."; exit 1; }
# shellcheck disable=SC1090
set -a; . "$ENV_FILE"; set +a

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${GPG_RECIPIENT:?GPG_RECIPIENT (the key fingerprint) is not set}"
[[ "$GPG_RECIPIENT" =~ ^[0-9A-Fa-f]{40}$ ]] || { echo "GPG_RECIPIENT must be the full 40-character key fingerprint."; exit 1; }
GNUPGHOME="${GNUPGHOME:-/srv/writ/backup-gnupg}"; export GNUPGHOME
LOCAL_DIR="${LOCAL_DIR:-/srv/writ/backups}"
KEEP_LOCAL="${KEEP_LOCAL:-7}"
KEEP_GIT="${KEEP_GIT:-30}"   # one file a day: 30 files = 30 days, the same as the Oracle bucket rule
PG_IMAGE="${PG_IMAGE:-docker.io/library/postgres:17}"   # pg_dump must be at least the server's major version
SCHEMAS="${SCHEMAS:-public auth}"
[[ "$KEEP_LOCAL" =~ ^[1-9][0-9]*$ && "$KEEP_GIT" =~ ^[1-9][0-9]*$ ]] || { echo "KEEP_LOCAL and KEEP_GIT must be whole numbers of 1 or more."; exit 1; }

CT=$(command -v docker || command -v podman || true)
[ -n "$CT" ] || { echo "Neither docker nor podman is installed."; exit 1; }
[ -n "${OCI_PAR_URL:-}" ] || [ -n "${GIT_REMOTE:-}" ] || { echo "Set OCI_PAR_URL or GIT_REMOTE, or the backup stays only on this machine."; exit 1; }
# Checked here, with the other settings. Inside the push function, an unset key would stop the whole script with no summary.
[ -z "${GIT_REMOTE:-}" ] || [ -n "${GIT_SSH_KEY:-}" ] || { echo "GIT_REMOTE is set but GIT_SSH_KEY is not."; exit 1; }

umask 077
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$LOCAL_DIR"
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
NAME="writ-$STAMP.dump.gpg"

schema_args=""
for s in $SCHEMAS; do schema_args="$schema_args --schema=$s"; done

echo "Dumping ($SCHEMAS) and encrypting..."
# The dump goes straight into gpg, so no plaintext file is ever written. pipefail makes a failed pg_dump stop the script.
# The connection string goes in through the environment, not the command line, so it is not visible in `ps`.
# shellcheck disable=SC2086
$CT run --rm -i ${CONTAINER_ARGS:-} -e DATABASE_URL "$PG_IMAGE" \
  sh -c 'exec pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --no-privileges '"$schema_args" \
  | gpg --batch --yes --trust-model always --recipient "$GPG_RECIPIENT" --output "$TMP/$NAME" --encrypt
[ "$(wc -c < "$TMP/$NAME")" -gt 1024 ] || { echo "The backup file is suspiciously small. Stopping."; exit 1; }
SIZE=$(wc -c < "$TMP/$NAME")
cp "$TMP/$NAME" "$LOCAL_DIR/$NAME"
echo "Encrypted: $NAME ($SIZE bytes)."
# Keep the newest KEEP_LOCAL files on this machine.
{ ls -1 "$LOCAL_DIR"/writ-*.dump.gpg 2>/dev/null || true; } | sort | head -n "-$KEEP_LOCAL" | while read -r f; do rm -f "$f"; done

fail=0

if [ -n "${OCI_PAR_URL:-}" ]; then
  echo "Uploading to Oracle Object Storage..."
  # The write URL is a credential: it goes to curl on stdin, not on the command line.
  if printf 'url = "%s"\n' "${OCI_PAR_URL%/}/$NAME" | curl -fsS --max-time 600 -X PUT --upload-file "$TMP/$NAME" -K - > /dev/null; then echo "Oracle: done."; else echo "Oracle upload FAILED."; fail=1; fi
fi

if [ -n "${GIT_REMOTE:-}" ]; then
  echo "Pushing to the backup repo..."
  push_git() {
    local w="$TMP/repo" heads
    local known="${GIT_KNOWN_HOSTS:-/srv/writ/backup-known_hosts}"
    [ -r "$known" ] || { echo "No $known file (docs/reference/backup.md, step 4)."; return 1; }
    export GIT_SSH_COMMAND="ssh -i $GIT_SSH_KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$known"
    # Only a repo with no branches counts as empty. Any other failure (network, key) stops here, before anything is forced.
    heads=$(git ls-remote --heads "$GIT_REMOTE" 2>/dev/null) || { echo "Cannot read the backup repo."; return 1; }
    if [ -z "$heads" ]; then
      git init -q -b main "$w" || return 1
      git -C "$w" remote add origin "$GIT_REMOTE" || return 1
    elif printf '%s\n' "$heads" | grep -q 'refs/heads/main$'; then
      git clone --depth 1 -q -b main "$GIT_REMOTE" "$w" || return 1
    else
      echo "The backup repo has branches but no main. Stopping."; return 1
    fi
    cp "$TMP/$NAME" "$w/$NAME" || return 1
    { ls -1 "$w"/writ-*.dump.gpg 2>/dev/null || true; } | sort | head -n "-$KEEP_GIT" | while read -r f; do rm -f "$f"; done
    git -C "$w" config user.name "writ-backup" || return 1
    git -C "$w" config user.email "writ-backup@localhost" || return 1
    git -C "$w" checkout -q --orphan fresh || return 1
    git -C "$w" add -A || return 1
    git -C "$w" commit -q -m "backup $STAMP" || return 1
    git -C "$w" push -q --force origin fresh:main || return 1
  }
  if push_git; then echo "GitHub: done."; else echo "GitHub push FAILED."; fail=1; fi
fi

if [ "$fail" -ne 0 ]; then echo "Backup finished with errors. The local copy is in $LOCAL_DIR."; exit 1; fi
# Optional: tell a heartbeat monitor (UptimeRobot) that the backup ran. No ping for a day means an alert.
[ -z "${HEARTBEAT_URL:-}" ] || curl -fsS --max-time 20 "$HEARTBEAT_URL" > /dev/null || echo "Heartbeat ping failed (the backup itself is fine)."
echo "Backup complete: $NAME"
