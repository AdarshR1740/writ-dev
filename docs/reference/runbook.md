# Runbook

What to do when something is wrong with the live site (`https://writ-v1.duckdns.org`). Setup is in `docs/hosting.md`. Security and key rotation: `SECURITY.md`.

## What is where

| Thing | Where |
|---|---|
| Web app files | `/srv/writ/current/web/dist` (a link to a folder in `/srv/writ/releases/`, last 3 kept) |
| MCP server | user service `writ-mcp` on the VM, port 3100 (private), logs: `journalctl --user -u writ-mcp -n 50` |
| App settings (public) | `/etc/writ/config.js` |
| MCP settings (secret) | `/srv/writ/mcp.env`, mode 600 |
| Edge function secrets | Supabase project secrets (`supabase secrets list`) |
| Caddy | Docker container `jobdeck-v2-caddy-1`, shared with jobdeck |
| Database | hosted Supabase project `plqzeqaswtokfsgudmld` |

## Is it up?

- Site: `curl https://writ-v1.duckdns.org/healthz` prints the commit being served. `deploy/deploy.sh` checks this after every deploy.
- `/healthz` answers 404 if the release has no such file (releases built before 7 Dec 2026). After a rollback the script checks the front page instead, so those releases pass too.
- MCP server: on the VM, `curl http://127.0.0.1:3100/healthz` prints `{"ok":true}`.
- UptimeRobot watches the site URL and emails you (set it up once, checklist 7.1).

## Roll back a bad release

```bash
./deploy/rollback.sh <user>@<vm-ip>             # newest other release
./deploy/rollback.sh <user>@<vm-ip> <commit>    # a named release (the first 7 characters are enough)
```

On the VM itself, run `bash /srv/writ/repo/deploy/rollback.sh [commit]` without the host.
It switches `/srv/writ/current`, restarts the MCP server and checks the site answers. `deploy.sh` does the same on its own when its health check fails.

**A rollback does not undo a migration.** The old app then runs on the new database. That works only if the migration was safe for the old
app (the rule in `docs/hosting.md`). If it was not, write a new migration that fixes the database (never edit an applied one), then deploy.
The AI functions are not rolled back either: the new ones stay live (see `docs/hosting.md`).
To restore data, use the safety copy in `backups/pre-migrate-<time>/` on the machine that deployed, or the daily backup (`docs/reference/backup.md`).
Restoring replaces data written since the copy. Decide that with care and write it in the incident log.

## Restore data

Daily encrypted backups go to an Oracle bucket and a private GitHub repo. Setup, the restore test and the disaster steps are in `docs/reference/backup.md`.

## Site up but blank or sign-in fails

1. Browser console: a request to `localhost` means `/etc/writ/config.js` is wrong.
2. Supabase dashboard: is the project paused (free tier, 7 days idle)? Restore it.
3. Supabase Auth, URL Configuration: the site URL is still listed.
4. Edge function logs in the Supabase dashboard (one JSON line per event, no writing or tokens in them).

## Rotate a secret

| Secret | How |
|---|---|
| `KEY_ENCRYPTION_SECRET` (encrypts saved provider keys) | The steps in `SECURITY.md`, "Rotating the encryption key". Do not just replace it: saved keys would stop working. |
| Supabase anon key | Supabase dashboard, then edit `/etc/writ/config.js` and `WRIT_SUPABASE_ANON_KEY` in `/srv/writ/mcp.env`, then `systemctl --user restart writ-mcp`. |
| Supabase service-role key | Supabase dashboard, then update every place it is set: edge function secrets, and your shell when you run scripts. It is never in `/etc/writ/config.js`. |
| MCP OAuth client secret | Supabase dashboard, OAuth Apps, then update it in claude.ai under the connector's advanced settings. |
| A leaked provider key (OpenAI, Anthropic) | Revoke it at the provider first. Then the owner saves a new one in Writ's AI settings. |

After any rotation: sign in, run one AI action, and check `/healthz`.

## Add a platform admin

Spec: `docs/specs/client-accounts.md` (criteria 20 to 26). The app has no screen for this. Run in the Supabase SQL editor (replace the value with the person's profile id; they must have signed up first):
`insert into platform_admins (user_id) values ('<user id>');`
To remove one: `delete from platform_admins where user_id = '<user id>';`. Every admin read is in `admin_access_log`, and each client owner sees their own rows.

## Clean up the admin access log

Rows are kept 12 months. The log refuses edits and deletes, so a clean-up needs the trigger off, as the database owner, in one transaction:
`begin; alter table admin_access_log disable trigger admin_access_log_no_change; delete from admin_access_log where created_at < now() - interval '12 months'; alter table admin_access_log enable trigger admin_access_log_no_change; commit;`

## Close a client

Not built. A client owner cannot be deleted from the app (criterion 30). Ask the owner of the database to handle it by hand, and write down what was done.

## Delete an account

Spec: `docs/specs/client-accounts.md` (criteria 28 to 32) and `docs/specs/account-deletion.md`. Only the client owner can do this. A person asks the client owner by email.

1. The client owner is set when the client is created (the migration, or the client invite). No SQL is needed.
2. The client owner opens Team, chooses "Delete account" for the person, and confirms. The person is locked out at once and erased in 30 days.
3. To undo it inside the 30 days: Team, "Deletion requests", Cancel.
4. Daily at 04:30 UTC a timer on the VM runs `deploy/erase.sh`. It calls `erase_due_accounts()`. It prints "Erased accounts: N".
   Check it with `journalctl --user -u writ-erase.service -n 20`. A line "erase failed for profile <id>" means that person stays locked and
   the next run retries. Read the cause in the database log, and fix it.
5. Install the timer (once, like the backup timer; same settings file `/srv/writ/backup.env`):
   `mkdir -p ~/.config/systemd/user && cp /srv/writ/repo/deploy/writ-erase.service /srv/writ/repo/deploy/writ-erase.timer ~/.config/systemd/user/`
   then `systemctl --user daemon-reload && systemctl --user enable --now writ-erase.timer`.
6. A locked person's open session still works until its token expires (about 1 hour). The ban stops sign-in and refresh.
7. Backups made before the erase still hold the old data until they expire (see `docs/reference/backup.md`: Oracle 30 days, the
   private repo keeps the last 30 files).

## Incident log

For anything that hurt users or data (outage over 15 minutes, data lost or exposed, a secret leaked, a bad migration):

1. Stop the harm first (rollback, revoke the key, take the route down).
2. Add an entry to the top of `docs/reference/incident-log.md` right away, with the template there. Times in UTC.
3. Tell the people in "Who to tell" below.
4. When fixed, fill in the cause and the rule or test that stops a repeat. Use `/postmortem` for the rule.

## Who to tell

- You, the owner. The project has no other people, so nobody else is told today.
- If a workspace's data was exposed or lost, and the workspace is not yours: its owner, in plain words, with what happened and what was affected. Do this the same day.
- Supabase support, for a platform fault (paused or unreachable project).
- Add a second person or a legal contact here before the first outside user.
