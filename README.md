# Writ

*Expert content, AI-assisted.* Writ helps a team write B2B content that is checked against its own research and voice. A person writes. The AI researches, checks and suggests. Brand notes: [docs/brand.md](docs/brand.md).

## The flow

1. **Brief.** Title, keyword, format, topic, goal.
2. **Scope.** The writer states the core question and the expectations the piece must meet. The AI suggests in a thread.
3. **Piece research.** Web search with quoted passages, then a mandatory review.
4. **Outline.** One line of direction for each section, linked to the scope's points. A check says whether it still matches the idea.
5. **Each section:** research, review, a bullet brief, then writing by hand.
6. **Checks while writing:** grammar, facts against approved research, scope.
7. **Final check and sign-off,** with a provenance summary and an audit export.
8. **Learn from the piece.** Voice rules from your edits. You choose which to keep.

Every feature is described in [docs/reference/features.md](docs/reference/features.md).

## Layout

```
supabase/migrations/   database schema, row-level security, RPCs
supabase/functions/    edge functions: provider-keys, ai, fetch-url, research, publish (+ _shared)
supabase/tests/        pgTAP database tests
web/                   React + TypeScript + Vite app
mcp-server/            MCP server (lets Claude chats work with Writ)
deploy/                release, rollback and backup scripts for the VM
scripts/               cloud setup and local development scripts
docs/                  decisions, reference, specs, style guide (see docs/)
skills/                skills that use Writ
```

## Run it (Supabase cloud)

You need Node 20 or newer and a free project at [supabase.com](https://supabase.com). No Docker.

1. Create a project in the Supabase dashboard. Its ref is in the URL: `supabase.com/dashboard/project/<project-ref>`.
2. From the repo root run the setup:

   ```bash
   ./scripts/cloud-setup.sh <project-ref>
   ```

   On Windows, in PowerShell: `powershell -ExecutionPolicy Bypass -File scripts\cloud-setup.ps1 <project-ref>`.
   It signs you in to Supabase, links the folder, applies the migrations, sets the key-encryption secret once, deploys every Edge Function, and writes `web/.env.local`. Run it again after pulling changes.
3. In the dashboard, under **Authentication → URL Configuration**, set the Site URL to `http://localhost:5173` and add `http://localhost:5173/**` to the redirect URLs.
4. Start the app:

   ```bash
   cd web && npm run dev
   ```

   Open http://localhost:5173, create your account, confirm the email, and add your company.

**The encryption secret.** AI keys and WordPress passwords are encrypted with `KEY_ENCRYPTION_SECRET`, which lives only in the project's secrets. Never change it: every saved key would have to be added again.

**Optional, offline:** `./scripts/dev.sh` runs a separate local Supabase in Docker (needs Docker Desktop) and the web app. It keeps its own data and settings. Stop it with Ctrl+C. Edge functions in Docker reach only public addresses, so a model on `localhost` is not reachable; use a cloud key or a tunnel. Reset local data with `./scripts/reset-dev-data.sh`.

## Test

CI runs these jobs on every pull request (`.github/workflows/ci.yml`). Run them all on your computer with `./scripts/check.sh` (needs Docker or Podman), or run each by hand:

| Job | Covers | Command |
|---|---|---|
| `web` | lint, types, unit tests, build | `cd web && npm run lint && npm run typecheck && npm test && npm run build` |
| `mcp-server` | lint, tests | `cd mcp-server && npm run lint && npm test` |
| `edge-functions` | types and tests, with a fake database and fake AI providers | `deno check supabase/functions/*/index.ts && deno test --allow-env --allow-net=127.0.0.1,192.0.2.1 --allow-read=supabase/functions supabase/functions/` |
| `database` | a fresh database from every migration, then the pgTAP tests (row level security, locks, stages, sign-off, removal rights) | `npx -y supabase@2.122.1 start && npx -y supabase@2.122.1 test db` (needs Docker) |
| `e2e` | Playwright browser tests and axe accessibility checks on a local stack. No AI calls. | `cd web && npx playwright install chromium && npx playwright test` (local stack running, `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set) |

No automated test calls a real model API. A change on a provider's side shows up only when someone runs a step.

## Deploy

Writ runs on one Oracle VM, with Supabase as the database. Merge to `main` through a pull request with CI green, then from your machine:

```bash
./deploy/deploy.sh ubuntu@<vm-address>
```

The script shows a dry run of any database migrations first and asks for `yes`. It backs up, applies them, builds on the VM, switches over only if the build and tests pass, checks the release is live, and rolls back if not. Migrations go first and must work with the old app too. Details: [docs/hosting.md](docs/hosting.md). If something breaks: [docs/reference/runbook.md](docs/reference/runbook.md). Backups: [docs/reference/backup.md](docs/reference/backup.md).

## Free limits and the monthly check

Writ runs on free tiers, so a limit hit is the risk. Once a month (first Monday) check each line and write the date. The limits were written in Dec 2026; compare them with each provider's pricing page.

| Where | Look at | Free limit | Last checked |
|---|---|---|---|
| Supabase dashboard, Usage | database size, egress, function calls, auth users | 500 MB database, 5 GB egress, 500K function calls, 50K users | |
| Supabase dashboard | project not paused | pauses after 7 days of no activity | |
| Oracle console, Billing | cost shows $0; budget alert at $1 still set; instance says "Always Free-eligible" | Always Free shape | |
| The VM | `df -h /` and `free -m` | disk and memory left for jobdeck too | |
| GitHub, Actions | minutes used this month | no minute limit while the repo is public (private repos on the free plan get 2,000) | |
| Backups | newest file in the Oracle bucket and in the backup repo is under 2 days old; bucket usage; the Oracle write URL's expiry date; last restore test (every 3 months) | Oracle Always Free: about 20 GB, 50,000 requests a month | |
| AI providers, in Writ | spend per workspace against its budget | your own budgets | |

If a number is above 70% of its limit, write the date and the plan (trim data, change tier, or move) in `docs/decisions/`. Set a repeating monthly reminder for this check.

## Docs

- [docs/reference/features.md](docs/reference/features.md): what each part does, and known limits.
- [docs/decisions/](docs/decisions/README.md): why each choice was made, one file per decision.
- [docs/philosophy.md](docs/philosophy.md): the thinking behind Writ.
- [docs/prompts.md](docs/prompts.md): every AI prompt.
- [docs/specs/](docs/specs/README.md): feature specs. [docs/style-guide/](docs/style-guide/README.md): writing and UI style.
- [SECURITY.md](SECURITY.md): how to report a problem. [LICENSE](LICENSE): terms of use.
