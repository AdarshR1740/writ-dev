# Release check, December 2026

Phase 10 of `docs/AUDIT-fix-checklist.md`. Each result names the command, where it ran and the result.
Checked on `main` at `cd1777a` (merge of PR 46), 9 Dec 2026.

## 10.1 Full checks

| Check | Command | Where | Result |
|---|---|---|---|
| Web lint, types, tests, build | `cd web && npm run lint && npm run typecheck && npm test && npm run build` | owner's machine | lint 0 warnings and 0 errors; typecheck passed; 54 files, 422 tests passed; build passed (two chunks over 500 kB, a warning only) |
| MCP server lint and tests | `cd mcp-server && npm run lint && npm test` | owner's machine | lint 0 warnings and 0 errors; 9 files, 166 tests passed |
| Edge functions, types | `deno check supabase/functions/*/index.ts` | Claude's machine | exit 0 |
| Edge functions, tests | `deno test --allow-env --allow-net=127.0.0.1,192.0.2.1 --allow-read=supabase/functions supabase/functions/` | Claude's machine | 254 passed, 0 failed |
| Database (pgTAP) | `npx -y supabase@2.122.1 test db` | owner's machine, Podman (`DOCKER_HOST` set to the Podman socket), after `supabase start` | 14 files, 252 tests, `Result: PASS`. All 51 migrations applied to a fresh database. |
| Browser tests | `cd web && npx playwright test`, with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` taken from the local stack (`supabase status -o env`) | owner's machine, local stack at `http://127.0.0.1:54321` | 6 passed, 0 failed |
| Dependency audit | `npm audit` in `web` and in `mcp-server` | Claude's machine | 0 vulnerabilities in each |
| CI on `main` | `gh run view 48292062291` | GitHub | `web`, `mcp-server`, `edge-functions`, `database` and `e2e` all success |

## Not verified

- No visual or manual check of the app was done for this release check. The browser tests cover sign-in, the piece list, a new piece and sign-out only.
- `supabase stop` does not work with Podman (a container list format error). The containers were stopped with `podman stop` instead.

## How to run the database and browser tests with Podman

1. `systemctl --user enable --now podman.socket`
2. `export DOCKER_HOST=unix://$XDG_RUNTIME_DIR/podman/podman.sock`
3. `npx -y supabase@2.122.1 start`, then the test command.
4. Before the browser tests, stop `writ-dev.service` (it holds port 5173 and reads `web/.env.local`, which points at the hosted project). Take the address and key from `supabase status -o env`.
5. Stop the stack with `podman stop` on the `supabase_*_writ-dev` containers, and start `writ-dev.service` again.

## 10.2 Reviews

Read-only subagent reviews of the merged work, by phase (9 Dec 2026). They were static reads: nothing was run by the reviewers, and each finding was checked against the code before a fix.

| Review | Result |
|---|---|
| `secure-reviewer`, phase 3 (PR 17) | no critical issue; 5 gaps, listed below |
| `secure-reviewer`, 9.9 (migrations 20261212 to 20261219, erase job) | no exploitable issue |
| `diff-reviewer`, phases 3 and 4 | 5 findings |
| `diff-reviewer`, phase 5 tests | no test that cannot fail; 3 gaps |
| `diff-reviewer`, phase 6 refactor | no behaviour change found in the sampled code |
| `diff-reviewer`, phase 7 operations | 5 findings |
| `diff-reviewer`, phase 8 UI | 5 findings |
| `diff-reviewer`, later features (PRs 23, 34, 36, 37, 40 to 43) | 3 findings |
| both reviewers, then the fixes below (branch `fix/review-findings`) | 1 bug in the fix (focus after `autoFocus`), 1 trap window, 1 over-broad regex, 1 `kong` host: all fixed |

### Fixed on `fix/review-findings`

1. Client role and admin flag are cleared when a different person signs in (`session.tsx`).
2. A per-person limit of 120 calls a minute on the edge functions (`rate-limit.ts`, `requireUser`). `USER_CALLS_PER_MINUTE` changes it; 0 turns it off.
3. A dialog keeps Tab inside it and gives focus back to its opener (`Modal`).
4. An error boundary shows a message and a reload button instead of a blank page.
5. The "Run again" button says it uses the AI model again. The reviewer's "duplicate records" claim was checked and is not a fault: the rerun is meant to be a real new run.
6. `PINNED_FETCH=off` counts only in tests (`WRIT_TEST=1`) or when `SUPABASE_URL` is this machine.
7. A database error's message is no longer logged (it can quote a user's value).
8. Rollback skips a half-built release; a dropped deploy cleans up; `GIT_SSH_KEY` is checked early; the backup service has a 30 minute timeout.

### Left open on purpose (known gaps, each with a reason)

| Gap | Reason |
|---|---|
| "Add a company" shows to plain members (`ClientPage.tsx`) | The database refuses it with a clear message; cosmetic |
| Delete piece stays disabled if the lock read fails (`PieceMenu.tsx`) | Rare; needs a retry design |
| A second `confirm()` silently cancels the first (`Dialogs.tsx`) | Needs a decision on queueing |
| Ask Writ Escape handler is outside the modal stack | The reviewer did not confirm it |
| Focus is lost when Run and Stop swap; a response after Stop is discarded | Needs a design for focus and for late answers |
| The publish step hides the cause of a fetch failure | Message wording and logging change |
| History queries are not paged (1,000 row cap) and a long `.or()` filter | Needs a paging change; no report of a problem yet |
| `parseBody` errors carry no `field` | Message-only today |
| MCP rate limit keys on the full IPv6 address (use the /64) | MCP server only; low use |
| Local-model URLs may use http with a key | Local models only; the owner chooses the URL |
| `XDG_RUNTIME_DIR` in `deploy/lib.sh` | The VM has linger on, so it works today |
| Deploy pulls the checked-out branch, not `$BRANCH` | Matters only if `WRIT_BRANCH` is not `main` |
| Timing in two outline tests; mocked database in handler tests; browser tests cover 6 flows; no tests for `llm.ts` and `prompt-overrides.ts` | Test debt, no bug known |
| `piece_events` erase scrub covers only 5 keys | Verify the keys that can occur |
| After a user switch with two failed reads, the client role stays empty until the next refresh | Deliberate: safer than showing the last person's role |

### Checks after the fixes

- Web: lint, typecheck, 430 tests, build passed. Deno: `deno check` exit 0, 265 tests passed. MCP server: 166 tests passed (before the last edits, which did not touch it).
- Not run after the fixes: pgTAP and Playwright (no change to the database or the browser flows). The CI run on the pull request will run them.

## 10.3 Definition of done, walked for this release

Walked 9 Dec 2026 against `definition-of-done.md` (25 items), on `main` at `c258cdb`. Claude lists; the owner decides if it is done.
"Proof" is a command run this session, a file that exists, or a result in section 10.1 or 10.2.

| # | Item | Status | Proof or reason |
|---|---|---|---|
| 1 | Each spec criterion has a passing test | done | Per feature in the PRs; full runs in 10.1 |
| 2 | Full suite passes | done | 10.1: web 422 then 430, MCP 166, deno 254 then 265, pgTAP 252, Playwright 6; CI on `main` `c258cdb` is `success` (`gh run list`, run 48304092385) |
| 3 | Lint and types pass | done | 10.1 and "Checks after the fixes" |
| 4 | `diff-reviewer` reviewed | done | 10.2. Reviews ran by phase after merge, not before each commit. Ignored findings are in "Left open on purpose" |
| 5 | No package added without approval | not verified | Approvals are in `docs/decisions/package-approvals.md`. Dependabot bumps (for example `pdfjs-dist` 5 to 6) were merged as upgrades, not new packages. A full diff of every lockfile was not done |
| 6 | No secrets; `.env.example` updated | done | `git grep` for key, JWT and private-key patterns found nothing. `USER_CALLS_PER_MINUTE` and `PINNED_FETCH` are in `supabase/functions/.env.example` |
| 7 | Small commits, `type: message`, feature branch | done, with one note | Every commit since 1 Dec is typed except Dependabot titles ("Bump ..."), which the bot writes |
| 8 | Loading, empty and error states seen | not verified | `ui-check-2026-12-07.md` scanned 14 screens; error boundary added in PR 47 was not seen on the live site |
| 9 | Save, reopen, clear, counts match | not verified | Playwright covers sign-in, list, new piece, sign-out only (10.1) |
| 10 | Running actions animate and have Stop | done, with a gap | Stop exists. Focus is lost when Run and Stop swap (open gap, 10.2) |
| 11 | Keyboard use and axe pass | done, with a gap | axe runs in Playwright (`web/e2e/helpers.ts`), 6 of 6 passed. Modal focus trap fixed in PR 47. Not tested by hand on the live site |
| 12 | Owner looked at the local instance | **owner to prove** | Claude cannot see the owner's screen |
| 13 | Labels plain | done | `ui-check-2026-12-07.md`: no unnamed buttons or links |
| 14 | `secure-reviewer` reviewed | done | 10.2: phase 3 and 9.9. Other auth or input work was in those phases |
| 15 | Input validated, data encrypted, logs hold no personal data | done | Provider keys stored encrypted (`PRIVACY.md`). PR 47: database messages no longer logged. Gap: `piece_events` scrub covers 5 keys (10.2) |
| 16 | Spec states what data is stored and why | done | `PRIVACY.md`, "What we store, and why" |
| 17 | New migration; no applied one edited | done | Newest is `20261219000000_deletion_skips_platform_admins.sql`; `git diff c258cdb~30 c258cdb -- supabase/migrations` shows only added files |
| 18 | Rollback possible; no column dropped with its last use | done, with a note | Migrations are not rolled back by the scripts (`production-only-for-now.md`). No column drop was found in the 9.9 review |
| 19 | PR open and CI green | done | PRs 45, 46, 47 merged with CI green |
| 20 | Checked on staging | **not applicable by decision** | `docs/decisions/production-only-for-now.md`: no staging until the first outside user. Owner to confirm |
| 21 | README deploy steps and rollback current | done | `README.md` line 78 and `docs/hosting.md` ("To go back by hand: `./deploy/rollback.sh`") |
| 22 | Health check, monitoring, backup, restore tested | done, owner to confirm | `/healthz` returned `c258cdb` (handoff note). Restore test recorded 2026-12-07 in `docs/reference/backup.md` (22 pieces, 63 sections, 2 users, no errors). Repeat due about 7 Mar 2027. Disaster restore is not rehearsed |
| 23 | Docs changed where behaviour changed | done | PR 47 updated `backup.md`, `runbook.md`, `PRIVACY.md`, this note, the checklist |
| 24 | Lessons asked for | done | 11 lessons written to the brain's `lessons.md` (not committed there) |
| 25 | `HANDOFF.md` written | done | Written, git-ignored |

Summary: 19 done (4 of them with a gap or note: 7, 10, 11, 18), 1 done pending owner confirmation (22), 1 owner proof (12), 1 not applicable by decision (20), 3 not verified (5, 8, 9).

## 10.4 Audit re-run

Re-run 9 Dec 2026 against `docs/AUDIT-philosophies.md` (112 issue IDs) and `docs/AUDIT-fix-checklist.md`. It was a coverage check, not a second full code read.

- Checklist: 98 items ticked, 4 open (9.10, 10.3, 10.4, 10.5). Item 0.1 was `[~]`; it is now ticked (below).
- 0.1 proof: `gh api repos/:owner/:repo/rulesets` shows the ruleset "Protect main", enforcement `active`, with rules `pull_request`, `required_status_checks` (`web`, `mcp-server`, `edge-functions`), `non_fast_forward` and `deletion`.
- 102 of 112 audit IDs appear in the checklist. The other 10 need no fix item:

| ID | Reason no item exists |
|---|---|
| G1, F1 | History: early work went straight to `main`. Since the ruleset, all work goes through pull requests (45, 46, 47) |
| F3 | Points to G9 (`HANDOFF.md` handling), which is closed |
| C8 | Tests now gate the merge through CI; the deploy also runs them |
| A10 | Observation: two ways of pinning; works |
| D5 | Observation: migration churn, not a rule break |
| D6 | Observation: Supabase runs each file as one unit. Not verified; pgTAP applies all 51 migrations to a fresh database (10.1) |
| O8 | Observation: build on a small VM; swap workaround is in `hosting.md` |
| S4 | Minor: old commit style differs |
| X14 | Observation: `claimsOf` runs only after Supabase accepts the token; code order enforces it |

- Still open with a written reason: 9.10 (India data law, decided 9 Dec 2026) and the "Left open on purpose" table in 10.2.
- Not re-verified in this pass: anything on the live site beyond `/healthz`, and the three "not verified" items in 10.3 (5, 8, 9).
