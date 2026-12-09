# Database backup and restore

A daily encrypted backup of the hosted database, sent to two places: an Oracle Object Storage bucket and a private GitHub repo.
Free-tier Supabase projects have no automatic backups, so this is the only copy outside the live database.

Files: `deploy/backup.sh`, `deploy/restore-test.sh`, `deploy/writ-backup.service`, `deploy/writ-backup.timer`.

## How it works
- A systemd timer on the VM runs `deploy/backup.sh` at 03:30 UTC (plus up to 10 minutes). It needs docker or podman on the VM (docker is there for Caddy).
- `pg_dump` runs in a `postgres:17` container against the hosted database and dumps the `public` and `auth` schemas (custom format).
- The dump goes straight from `pg_dump` into `gpg`, so no plaintext file is written. The script checks that `pg_dump` succeeded and that the file is not tiny.
  It cannot read the file back, because the private key is not on the VM. The restore test (step 8) is what proves a backup can be restored.
- The dump is encrypted with the **public** gpg key. The private key is never on the VM, so a break-in on the VM cannot read old backups.
- The encrypted file goes to the Oracle bucket (a pre-authenticated write URL; it can write, not read or list) and to the backup repo
  (newest 30 files, history squashed to one commit so the repo does not grow). The newest 7 files also stay in `/srv/writ/backups`.
- If one destination fails, the other still runs, and the script ends with an error.
- Retention in one place (the privacy notice quotes it, so change both together): Oracle bucket 30 days (lifecycle rule, set by hand in step 3), GitHub repo newest 30 files (30 days, `KEEP_GIT` in `deploy/backup.sh`), VM newest 7 files.

## What is in it, and what is not
- In: every table in `public` (all Writ data) and `auth` (users, password hashes, identities). Treat the file as secret even though it is encrypted.
- Not in it: Supabase Storage files (Writ has none today), edge function secrets, Auth and OAuth settings, project settings.
- The saved AI provider keys are in the backup, encrypted by `KEY_ENCRYPTION_SECRET` (and `KEY_ENCRYPTION_SECRET_V<n>`). Those secrets live only in
  Supabase. **Keep a copy of each in your password manager**, or a restored backup cannot decrypt the saved keys.

## One-time setup

### 1. Make the key pair (on your machine)
```bash
gpg --quick-generate-key "writ-backup" default default never
```
Set a passphrase when asked. Then:
```bash
gpg --list-keys --with-colons writ-backup | awk -F: '/^fpr/{print $10; exit}'
```
```bash
gpg --export --armor writ-backup > writ-backup-public.asc
```
```bash
gpg --export-secret-keys --armor writ-backup > writ-backup-private.asc
```
Save `writ-backup-private.asc` and the passphrase in your password manager (a second offline copy is wise), then delete the private file from disk.
**If you lose the private key, every backup is unreadable.** Copy `writ-backup-public.asc` to the VM (for example with `scp`).

### 2. Import the public key on the VM
```bash
mkdir -m 700 /srv/writ/backup-gnupg
```
```bash
GNUPGHOME=/srv/writ/backup-gnupg gpg --import writ-backup-public.asc
```

### 3. Oracle bucket and write URL
1. Console, Storage, Buckets, create a bucket: name `writ-backups`, **Standard** tier, private.
2. In the bucket, Lifecycle Policy Rules, create a rule: delete objects older than **30 days**. The console may ask to create a policy that lets the Object
   Storage service manage objects; say yes. This keeps the bucket small.
3. In the bucket, Pre-Authenticated Requests, create one: access type **Permit object writes**, listing off, an expiry date about a year away.
   **Copy the URL now; Oracle shows it once.** It ends with `/o/`. Put the expiry date in your calendar (the monthly check lists it).
4. Free limits (check them on Oracle's Always Free page, they can change): about 20 GB of Object Storage and 50,000 requests a month. A backup is well under 1 MB a day.
   Check Billing still shows $0 and the $1 budget alert is set.

### 4. GitHub backup repo
1. Create a **private**, empty repo (no README), for example `writ-backups`.
2. On the VM make a key that only this repo uses:
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/writ_backups -N "" -C writ-backup
   ```
   ```bash
   cat ~/.ssh/writ_backups.pub
   ```
3. In the repo: Settings, Deploy keys, Add deploy key, paste it, tick **Allow write access**.
4. Pin GitHub's host key on the VM, so a fake GitHub cannot take the push:
   ```bash
   ssh-keyscan -t ed25519 github.com > /srv/writ/backup-known_hosts
   ```
   ```bash
   ssh-keygen -lf /srv/writ/backup-known_hosts
   ```
   Compare the `SHA256:...` fingerprint with the ed25519 one on GitHub's page "GitHub's SSH key fingerprints" (docs.github.com). If they differ, delete the file and stop.

### 5. Database connection string
Supabase dashboard, Project Settings, Database, Connection string. Use the **Session pooler** one (it works over IPv4). Replace `[YOUR-PASSWORD]` with the
database password. If you do not know it, you can reset it on the same page (the CLI does not depend on it).

### 6. Settings file on the VM
Create `/srv/writ/backup.env`. It must be mode 600 and owned by the user who runs the timer, or the script refuses to run. Put each value in single quotes:
```
DATABASE_URL='postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres'
GPG_RECIPIENT='<the fingerprint from step 1>'
OCI_PAR_URL='<the pre-authenticated URL ending in /o/>'
GIT_REMOTE='git@github.com:<you>/writ-backups.git'
GIT_SSH_KEY='/home/<vm user>/.ssh/writ_backups'
# optional: HEARTBEAT_URL='<a UptimeRobot heartbeat URL>'
```
```bash
chmod 600 /srv/writ/backup.env
```
Skip `OCI_PAR_URL` or `GIT_REMOTE` to use only one destination (the script needs at least one).

### 7. Install the timer and run it once
```bash
loginctl enable-linger $USER
```
(It is already on if the MCP service runs. It lets user timers run after logout and reboot.)
```bash
mkdir -p ~/.config/systemd/user && cp /srv/writ/repo/deploy/writ-backup.service /srv/writ/repo/deploy/writ-backup.timer ~/.config/systemd/user/
```
```bash
systemctl --user daemon-reload && systemctl --user enable --now writ-backup.timer
```
```bash
systemctl --user start writ-backup.service && journalctl --user -u writ-backup -n 30
```
The log must end with "Backup complete". Then check both places: the file is in the Oracle bucket (console), and in the GitHub repo.
The repo must hold the deploy script first, so deploy before step 7 (the unit runs `/srv/writ/repo/deploy/backup.sh`).

### 8. Restore test, once now and every 3 months
On your own machine (needs docker or podman and the private key in your gpg keyring). Download one backup file from the repo or the bucket, then:
```bash
bash deploy/restore-test.sh ~/Downloads/writ-<time>.dump.gpg
```
It decrypts, restores into a throwaway Postgres container and prints row counts. It ends with "Restore finished with no unexpected errors".
Compare the counts with the app. Then write the date in the table below.

| Date | Backup file | Result |
|---|---|---|
| 2026-12-07 | writ-20261207T112046Z.dump.gpg | Restored on a throwaway Postgres 17. 22 pieces, 63 sections, 2 users. No unexpected errors. |

## If a backup fails
- Look: `systemctl --user status writ-backup` and `journalctl --user -u writ-backup -n 50`.
- Without a heartbeat monitor a failure is silent. The monthly check in the README catches an old newest file. Add `HEARTBEAT_URL` if your UptimeRobot plan has heartbeat monitors.
- Common causes: the database password changed; the PAR expired (make a new one, edit `backup.env`); the deploy key lost write access; the VM disk is full.

## Disaster restore (not rehearsed)
Use a new Supabase project if the old one is gone.
1. Apply the migrations to the new project (`supabase link`, then `db push`).
2. Decrypt the newest backup on your machine, then restore the data only. Start from:
   `pg_restore --data-only --disable-triggers --no-owner -d "<new connection string>" <dump>`.
   This exact command has not been tested against a real Supabase project. Practice it on a spare project first.
3. Set the edge function secrets again, including `KEY_ENCRYPTION_SECRET` (and `_V<n>`) from your password manager.
4. Redo the Auth and OAuth settings (`docs/hosting.md`) and point `/etc/writ/config.js` and `/srv/writ/mcp.env` at the new project.
5. Add an entry to `docs/reference/incident-log.md`.
