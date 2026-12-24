# Writ: project rules

## Database migrations
- Never edit a migration file that has been applied to the database (or pushed). The database records the file's number as done and
  skips it from then on, so an edit never reaches it. Always add a new migration with a new, later number (for example one that
  drops and recreates a function).
- Only a migration that has never been applied anywhere may be changed.
- Name a new migration with a number later than the highest one in `supabase/migrations/`, not today's date. Check with
  `ls supabase/migrations | tail -1`. A date-based name that sorts earlier applies in the wrong order on a fresh database.
- When a tool reports "migration not applied" and the database was migrated, check the object itself first (for example the
  function's signature in `pg_proc`): it may exist in an older form.

## Git and pull requests
- Never commit to `main`. Work on a branch named `type/short-name` (for example `chore/ci`, `fix/search-escape`).
- Commit message format: `type: short description`. Types: `feat`, `fix`, `docs`, `chore`, `ci`, `build`, `test`, `refactor`.
- One branch and one pull request for related work done together (several features, fixes or docs in one session or for one goal). Do not make a branch per feature. Name the branch after the main goal.
- One commit per thing inside that branch. Merge only through a pull request with CI green (`web`, `mcp-server`, `edge-functions`).
- Use a separate branch only for unrelated work, or for a part that must ship or roll back alone (for example a database migration).
- Do not push a minor change (a rule tweak, a small docs fix) as its own branch or pull request. Keep it uncommitted and commit it with the next real branch.

## Work delegated to agy
- Give each agy task a branch named `type/short-name` (for example `feat/delete-piece`), never `agy/...`. If the task belongs with related work already on a branch, use that branch.
- Agy must commit its work on that branch before the task ends. Uncommitted edits in a worktree can be lost.
- Run `test-runner` and `diff-reviewer` on the branch, then merge only through a pull request with CI green.
- Remove the worktree (`git worktree prune`) and the branch only after the pull request is merged.

## Dependencies
- `package.json` keeps `^` ranges. The lockfile fixes exact versions, and CI uses `npm ci`.
- Keep one version of `typescript` and `@supabase/supabase-js` across `web`, `mcp-server` and the edge functions.
- Pin the Supabase CLI to an exact version in scripts (never `supabase@2` or `latest`).

## Run
- Cloud project: `./scripts/cloud-setup.sh <project-ref>` once (and after pulling migrations or function changes), then `cd web && npm run dev`.
- Local Docker stack (optional): `./scripts/dev.sh`. Reset its data with `./scripts/reset-dev-data.sh`.

## Test
- All the CI jobs, in about a minute: `./scripts/check.sh` (needs Docker or Podman; CodeQL runs only on GitHub). Without the database and browser tests: `./scripts/check.sh --quick`.
- Web: `cd web && npm run lint && npm run typecheck && npm test && npm run build`.
- MCP server: `cd mcp-server && npm run lint && npm test`.
- Edge functions: `deno check supabase/functions/*/index.ts && deno test --allow-env --allow-net=127.0.0.1,192.0.2.1 --allow-read=supabase/functions supabase/functions/`.
- Database (needs Docker or Podman): `npx -y supabase@2.122.1 test db`. pgTAP files are in `supabase/tests/database/`.
- Browser tests: `cd web && npx playwright test` (local stack running).
- Run the tests through the `test-runner` agent. Say plainly when a check could not run (for example no Docker).

## Deploy
- Merge to `main` by pull request with CI green. Then `./deploy/deploy.sh ubuntu@<vm-address>` from your machine. It shows a dry run of migrations and waits for `yes`, then deploys the edge functions and the web app.
- Details: `docs/hosting.md`. Rollback and incidents: `docs/reference/runbook.md`. Backups: `docs/reference/backup.md`.
- Never push, merge or deploy without the user's yes.

## Where things are
- `docs/decisions/`: why each choice was made, one file per decision (index in its README). `docs/reference/`: features, runbook, backups, audits. `docs/specs/`: feature specs. `docs/style-guide/`: style.
- `docs/AUDIT-fix-checklist.md`: the open fix list, by phase.
- The UI step is called "Scope". Do not write "Reader contract" in new text. Old migrations and AI prompt strings still contain it; leave them (applied migrations never change, and prompt changes need their own review).
