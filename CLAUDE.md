# Writ: project rules

## Database migrations
- Never edit a migration file that has been applied to the database (or pushed). The database records the file's number as done and
  skips it from then on, so an edit never reaches it. Always add a new migration with a new, later number (for example one that
  drops and recreates a function).
- Only a migration that has never been applied anywhere may be changed.
- When a tool reports "migration not applied" and the database was migrated, check the object itself first (for example the
  function's signature in `pg_proc`): it may exist in an older form.

## Git and pull requests
- Never commit to `main`. Work on a branch named `type/short-name` (for example `chore/ci`, `fix/search-escape`).
- Commit message format: `type: short description`. Types: `feat`, `fix`, `docs`, `chore`, `ci`, `build`, `test`, `refactor`.
- One commit per thing. Merge only through a pull request with CI green (`web`, `mcp-server`, `edge-functions`).

## Work delegated to agy
- Give each agy task its own branch named `type/short-name` (for example `feat/delete-piece`), never `agy/...`.
- Agy must commit its work on that branch before the task ends. Uncommitted edits in a worktree can be lost.
- Run `test-runner` and `diff-reviewer` on the branch, then merge only through a pull request with CI green.
- Remove the worktree (`git worktree prune`) and the branch only after the pull request is merged.

## Dependencies
- `package.json` keeps `^` ranges. The lockfile fixes exact versions, and CI uses `npm ci`.
- Keep one version of `typescript` and `@supabase/supabase-js` across `web`, `mcp-server` and the edge functions.
- Pin the Supabase CLI to an exact version in scripts (never `supabase@2` or `latest`).
