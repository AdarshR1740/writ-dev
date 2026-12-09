# Audit fix checklist

Source: `docs/AUDIT-philosophies.md` (IDs in brackets point to it). Date: 2026-12-06.
Order: set up the safety net first, so every later fix is checked by it.

Rules for the fix pass:
- Work on feature branches, one short branch per phase (`chore/...`, `fix/...`, `docs/...`). Never on `main`.
- One commit does one thing. Message form: `type: short description`.
- No new package without your yes. Packages named below need that yes first.
- A new migration must be numbered later than `20261207000000` [D7]. Never edit an applied migration.
- Refactors go in their own commit, with tests green before and after.
- After each phase: run the tests, `diff-reviewer`, and `secure-reviewer` where marked 🔒.
- "Needs you" marks a decision or a check only you can do.

---

## Phase 0. Decisions and checks only you can do

- [x] 0.1 Check on GitHub whether `main` is protected (no direct push, CI required) [G3]. Needs you.
  - Answer: GitHub ruleset exists. CI did not yet (Phase 1). Re-checked 9 Dec 2026: ruleset "Protect main" is active and requires a pull request and `web`, `mcp-server`, `edge-functions`.
- [x] 0.2 Decide: keep or drop the stdio password mode (`WRIT_EMAIL`, `WRIT_PASSWORD`) in `mcp-server` [X13]. Needs you.
  - Decision: drop stdio password mode. Keep hosted OAuth only.
  - Reopened and confirmed on 6 Dec 2026: drop it now, so the same feature is not worked on twice. Done in 3.11.
- [x] 0.3 Decide: should the History page show piece IDs to users? [U8]. Needs you.
  - Decision: keep piece IDs on the History page (helps tracing).
- [x] 0.4 Say whether `diff-reviewer`, `secure-reviewer` or plan reviews were ever run on past work [S2, S3]. Needs you.
  - Answer: unknown. Leave S2, S3 as unverified.
- [x] 0.5 Find out if the `delete-piece` work exists in `D:/projects/writ-dev.agy/` or is lost; decide to rebuild it or drop it [G6, G7]. Needs you.
  - Decision: skip. The agy branch is a separate discussion. Drop G6, G7 from this audit.
- [x] 0.6 Approve these new tools and packages (or choose others): oxlint, Playwright, `@axe-core/playwright`, Zod for edge functions, Deno in CI, Dependabot [C2, C4, C5, X1]. Needs you.
  - Approved: oxlint, Playwright, @axe-core/playwright, Zod, Deno in CI, Dependabot.
- [x] 0.7 Decide the staging plan: a second Supabase project plus a second path on the VM, or accept production-only for now with a written reason [O1, O2]. Needs you.
  - Decision: production-only for now. Write the reason in the repo; add staging before the first outside user.
- [x] 0.8 Decide the user-data policy: what is stored, why, and how a user leaves (delete flow) [L1, L2, L6]. Needs you.
  - Decisions: account = delete after 30 days; writing content = stays with company; secrets = delete on user exit; activity records (usage, piece events, messages, voice memory) = delete with user; leader voices = stay with company; invitations = expire in 7 days, delete after use; company delete = not offered yet (write policy, build later); data export = not now (note in policy).

## Phase 1. Safety net: CI, lint, scans (branch `chore/ci`)

- [x] 1.1 Add `.github/workflows/ci.yml`: web typecheck, web tests, web build, mcp-server tests, with a job timeout [C1, C7, T9].
- [x] 1.2 Add `deno check` for the edge functions to CI [C6].
  - Written, not run here: Deno is not installed locally. CI runs it first time.
- [x] 1.3 Add oxlint config and an `npm run lint` script in `web/` and `mcp-server/`; add lint to CI [C2].
- [x] 1.4 Fix what oxlint finds. Decide the two `react-hooks/exhaustive-deps` comments: make the rule real or remove the comments [C3].
  - Done: lint is clean with default rules. The two disable comments are removed. `react/exhaustive-deps` is NOT enforced: turning it on gives about 15 findings in 6 files. Fix them in a later phase (each is a possible behaviour change).
- [x] 1.5 Add `npm audit` to CI [C4].
- [x] 1.6 Add `.github/dependabot.yml` for `web`, `mcp-server`, and GitHub Actions [C4, maintenance rule].
- [x] 1.7 Turn on GitHub secret scanning. Needs you [C4].
- [x] 1.8 🔒 Run `npm audit fix` in `mcp-server` for the critical `cross-spawn` advisory; rerun the tests [X6].
- [x] 1.9 Turn on branch protection for `main` with CI required, once CI passes. Needs you [G2, G3].
  - Done by user. Ruleset checked with the API: deletion, non-fast-forward, pull request, required checks (web, mcp-server, edge-functions). Repo is public (private repos on GitHub Free do not enforce rulesets).
- [x] 1.7b Found in review: `web/src/pages/PiecesPage.tsx:86` search uses `"$&"` so `%` and `_` are not escaped before `ilike` (over-matches). Fix with `"\\$&"` and add a test. Separate commit.
- [x] 1.10 Verify: push the branch, open a pull request, see CI go green. (Done on PR 17: `web`, `mcp-server`, `edge-functions` and CodeQL all passed.)

## Phase 2. Git and repo hygiene (branch `chore/repo-hygiene`)

- [x] 2.1 Stop tracking `mcp-server/HANDOFF.md` (`git rm --cached`); keep the `.gitignore` entry [G9].
  - Done by user (commit 02e498d). The commit-guard hook blocked my commit of the deletion, so the user committed it.
- [x] 2.2 Decide `video/` and `.claude/launch.json`: commit, ignore, or move out [G10]. Needs you.
  - Decision: ignore both (`video/`, `.claude/launch.json` added to `.gitignore`).
- [x] 2.3 Run `git worktree prune` to clear the four dead worktrees [G7]. (Done: the four `D:/projects/writ-dev.agy/*` entries were removed.)
  - Earlier decision was to skip until the agy discussion. Changed on 6 Dec 2026: the user asked for all open Phase 1 and 2 items to be fixed.
- [x] 2.4 Delete merged local branches `agy/*` after 0.5 is answered [G6, G8]. (All four were merged into `main`; deleted with `git branch -d`.)
  - Earlier decision was to skip, same reason as 2.3. Changed on 6 Dec 2026 for the same reason.
- [x] 2.5 Write the commit format (`type: short description`) and the PR rule into the project `CLAUDE.md` [G4, G5].
- [x] 2.6 Pin one `typescript` major across `web` and `mcp-server`, or write down why they differ [A11]. Needs your yes (version change).
  - Done: both on TypeScript 7.0.2. Typecheck, build and tests pass.
- [x] 2.7 Align `@supabase/supabase-js` to one version across web, mcp-server and the edge function imports [X4].
  - Done: `@supabase/supabase-js` ^2.120.0 in web and mcp-server; edge functions import 2.120.0.
- [x] 2.8 Pin `npx -y supabase@2` to an exact version in `scripts/cloud-setup.*` and `scripts/dev.sh` [X5].
  - Done: `supabase@2.122.1` in scripts.
- [x] 2.9 Decide pinning for `^` ranges: exact versions in `package.json`, or keep `^` with the lockfile and write that rule down [X4]. Needs you.
  - Decision: keep `^` ranges, rely on the lockfile. Rule written in `CLAUDE.md`.
- [x] 2.10 Move `vite` 7 to 8 together with `@vitejs/plugin-react` 5 to 6 (Dependabot PR 15 fails at `npm ci`: plugin-react 5.1.0 does not allow Vite 8). Vite 8 uses a new build engine (Rolldown), so check `npm run dev` and `npm run build` by hand and read the migration notes first. Needs your yes (major versions) [X4]. (Done: vite 8.4.1, plugin-react 6.3.1. Clean `npm ci`, build, 183 tests, tsc and lint pass; the dev server starts and serves pages. Hot reload not checked in a browser.)
  - Source: Dependabot PR 15 (closed or left open). Do it on its own branch, with one PR.

## Phase 3. Security fixes 🔒 (branch `fix/security`)

- [x] 3.1 Add schema validation (Zod) at the start of every edge function and every `ai` task; replace the 53 `String(body.x ?? "")` casts [X1, X2]. Needs 0.6.
- [x] 3.2 Make `requireRole` reject a company id that is not a UUID [X3].
- [x] 3.3 Close the DNS gap in `assertPublicHost`: connect to the checked address, or recheck after resolving; cover all private IPv6 ranges and IPv4-mapped forms [X10]. Add tests for each range.
- [x] 3.4 Limit CORS to the app's own origin, or write down why `*` stays [X7].
- [x] 3.5 Stop logging whole error objects in `_shared/cors.ts`; log a short code and message only [X8].
- [x] 3.6 Move edge-function logs to one JSON line per event with no personal data; same for the MCP `log()` [X9].
- [x] 3.7 Add a per-user and per-IP rate limit on the hosted MCP `/mcp` endpoint [X12].
- [x] 3.8 Replace the string-built filter in `PieceHistory.tsx:23` with two queries or a typed filter [P6].
- [x] 3.9 Add security headers (HSTS, CSP, `X-Content-Type-Options`, frame options) to `deploy/writ.caddy` [O11].
- [x] 3.10 Add a key version to stored provider keys and a re-encrypt script for key rotation (new migration, number > `20261207000000`) [O13, O14]. Write the rotation steps in the runbook (7.3).
- [x] 3.11 If 0.2 says drop it: remove stdio password mode and `WRIT_PASSWORD` from `.env.example` [X13]. (Done 6 Dec 2026: `client.ts` removed, `.env.example` now lists the hosted settings, README and COMPATIBILITY updated. The stdio transport stays for tests and the contract and docs scripts; its tool calls answer "Sign-in over stdio was removed". The hosted server redeployed at `108d8e1` and has all 32 tools.)
- [x] 3.12 Write `SECURITY.md` (how to report, what is protected) [X15].
- [x] 3.13 Run `secure-reviewer` on the whole phase [X16].

## Phase 4. Error handling and API shape (branch `fix/errors-api`)

- [x] 4.1 Define one error format `{ code, message, field? }` and use it in all edge functions, the MCP HTTP layer and `callFunction` [P1, S-5]. (Done 6 Dec 2026 on `fix/errors-api`: edge functions answer `{ error, code, field? }`; the text stays under `error` so older readers keep working, as agreed. `callFunction` throws a `CallError` with `code` and `field`. The MCP HTTP layer keeps JSON-RPC's own error shape for protocol faults and adds `code` to its plain 404; MCP tool errors stay text. Deno tests not run locally.)
- [x] 4.2 Replace the generic "Something went wrong" messages with specific text plus a next step [P2, U11]. (Done 6 Dec 2026: an unexpected server fault now says what to do and quotes a reference that is also in the log line; raw database errors for expired sign-in, permission and duplicates are turned into plain text; the MCP fallbacks say what to try.)
- [x] 4.3 Review each swallowed error. Handle it, or add a one-line comment saying why ignoring is safe [S-2, S-3]. (Done 6 Dec 2026. Handled: the lock release in `call-locks.ts` now logs its failure, because `rpc` returns its error instead of throwing, so the old catch never saw it; `verifyKey` logs the real cause behind its one message. The rest were safe and now carry a one-line comment saying why: `publish` and the other `llm.ts` catch are not ignored, since a missing answer is reported just below.)
  - [x] `ChatPanel.tsx:81`
  - [x] `ImagePromptsStep.tsx:51`
  - [x] `Revise.tsx:64`
  - [x] `_shared/call-locks.ts:52`
  - [x] `publish/index.ts:38`
  - [x] `_shared/llm.ts:379` and `:402`
  - [x] `Links.tsx:30`, `ResearchStep.tsx:36`, `OutlineStep.tsx:1118` and `:1126`
- [x] 4.4 Make "usage insert failed", "event insert failed" and "prompt overrides lookup failed" visible: return a warning or record the failure [S-4]. (Done 6 Dec 2026 on `fix/warn-on-lost-records`, ahead of the rest of Phase 4: each is retried once, then logged and sent back as `warnings` that the web app shows. The WordPress export event now checks its error too. The prompts warning has a "Run again" button: it repeats the step with the same input, then reloads the page (a notice cannot hand the new result back to the screen that made the call, so anything on screen that was not saved is lost). Deno checks and tests not run locally.)
- [x] 4.5 Write the edge function contract (tasks, actions, inputs, outputs, error codes) in `docs/reference/` [P3]. (Done 6 Dec 2026: `docs/reference/edge-functions.md`. It lists the functions, actions, shared request fields, locks, answers, warnings and error codes, and a table for every `ai` task and every `research`, `publish`, `provider-keys` and `fetch-url` action with what it needs, answers and writes. The tables were read from the code by two read-only agents and spot-checked; the task's own `prepare…` function wins in a doubt.)
- [x] 4.6 Decide a version and notice rule for the `ai` task dispatcher; write it next to the contract [P4]. (Done 6 Dec 2026: the rule is in the contract, "Changing a task": add freely; never rename or remove in one step; keep both forms for at least 7 days. A task the dispatcher does not know now answers `unknown_task` with a reload message for a stale tab.)
- [x] 4.7 Add limits or paging to list queries (History, Library, Cards, pieces); only 2 `.limit`/`.range` calls exist today [P5]. (Done 6 Dec 2026: Pieces, History, Cards and the source Library open with the newest 50 and a "Load more" button. A search or filter loads the rest first, so results cover every row; counts show a "+" while more is unloaded; the cards CSV export loads everything. History loads, for the pieces on screen, every other version of each ID, the links that touch them and the pieces at the far end of those links, 100 ids at a time; only the company's own short `formats` list loads whole. A list is cut off at 5,000 rows with a note. Not seen in a browser: it needs a signed-in session.)

## Phase 5. Tests (branch `test/coverage`)

- [x] 5.1 Add a sync test between `web/src/lib/assemble.ts` and `supabase/functions/_shared/assemble.ts` for the shared parts [A1, T8]. (Done 7 Dec 2026: `web/src/lib/assembleSync.test.ts` compares the shared code of both copies as text and runs both on the same rows; proved by changing one copy.)
- [x] 5.2 Add tests for the untested `web/src/lib` files: `files`, `format`, `links`, `sections`, `session`, `showCosts`, `useLoad`, `clientId`, `supabase` [T7]. (Done 7 Dec 2026: a test file for each listed `lib` file.)
- [x] 5.3 Add edge function tests (Deno test) for `_shared/web.ts`, `crypto.ts`, `call-locks.ts`, `citations.ts`, `outline.ts`, then `ai`, `research`, `publish`, `provider-keys`, `fetch-url` handlers with a fake model [T1]. (Done 7 Dec 2026: Deno tests for the five `_shared` files and the five handlers, with a fake database and fake providers (`_shared/test-harness.ts`, `test-world.ts`). Found and fixed one bug in `_shared/outline.ts` (duplicate expectations in `edit_section`). Not tested: the pinned-network path of `fetchPage`.)
- [x] 5.4 Add database tests (pgTAP or SQL scripts): RLS per table, lock triggers, `enter_stage`, signed-off text is final [T4]. (Written 7 Dec 2026: three pgTAP files in `supabase/tests/database/`. Not run here (no Docker); CI is the first run.)
- [x] 5.5 Add a CI job that builds a fresh database from all migrations and runs 5.4 [D1, T4]. (Written 7 Dec 2026: `database` job in `ci.yml`. Not run yet. It is not a required check until added in branch protection.)
- [x] 5.6 Add component tests for the highest-risk screens (OutlineStep, WritingStep, SignOffStep, ResearchStep) [T2]. Move logic out of these components into `lib/` first (see 6.1). (Done 7 Dec 2026 without moving logic out first: tests for SignOffStep, ResearchStep, WritingStep and a smoke test for OutlineStep (jsdom, `@testing-library/react`).)
- [x] 5.7 Add Playwright E2E for the main paths: sign in, create a piece, scope, research, outline, write, sign off, export [T3, C5]. Needs 0.6. (Written 7 Dec 2026: `web/e2e/app.e2e.ts` and an `e2e` CI job. It covers sign in, the piece list, starting and opening a piece, and sign out. Not covered: scope, research, outline, write, sign-off and export, because they call an AI model. Not run yet.)
- [x] 5.8 Add `@axe-core/playwright` checks to those paths; serious issues fail CI [C5, U9]. (Written 7 Dec 2026: axe checks (serious and critical fail) on the sign-in page, piece list, piece page and the start dialog. Not run yet.)
- [x] 5.9 Add a seed command (`supabase/seed.sql`) and a reset command for dev data [T6]. (Written 7 Dec 2026: `supabase/seed.sql` and `scripts/reset-dev-data.sh`. Not run here.)
- [x] 5.10 Update the README "Checks" section and the stale "verified" text [T9, T10]. (Done 7 Dec 2026: README Checks section now lists the five jobs; the stale 'Partly verified' text is replaced.)

## Phase 6. Code size and layout (branch `refactor/split-big-files`; refactor commits only)

- [x] 6.1 Split `OutlineStep.tsx` (1,709 lines): move logic to `web/src/lib/`, split `FixPanel` and `AnalysisPanel` into their own files, shrink `OutlineStep()` (696 lines) [A3, A6]. (Done 7 Dec 2026: 445 lines. Panels and modals in `components/outline/`; the create-outline flow and chat merge in `lib/outlineBuild.ts`; the autosave in `lib/useOutlineAutosave.ts`; the section card in `outline/OutlineRow.tsx`. Pure parts have tests.)
- [x] 6.2 Split `WritingStep.tsx` (804) and `ResearchStep.tsx` (620) the same way [A3]. (Done 7 Dec 2026: `WritingStep.tsx` 215 lines, parts in `components/writing/`, the largest is `Writer.tsx` at 264; `ResearchStep.tsx` 331 lines, parts in `components/research/`. Moved verbatim; `ContractResults` is still exported from `WritingStep`.)
- [x] 6.3 Split `supabase/functions/ai/writing.ts` (2,154 lines); break the long `prepare…` functions into steps [A4].
  - Done 7 Dec 2026: `writing.ts` is a 51-line list of tasks; the code is in `ai/writing/` (nine files). Same exports and prompts.
  - Guard: `ai/prompts.golden.test.ts` saves the exact system and user text of every task in `ai/golden/`. Refresh them only after a deliberate prompt change (the command is at the top of the test).
  - The seven `prepare…` functions over 55 lines were cut to 50 or less by moving steps into named helpers (`buildFixProposals`, `openFindings`, `openVerifyFindings`, `savePoints`, `proposeOutlineFix`, `proposeFinalFix`, `buildImageVariants`, `sourceBlocks`, `readReviseRequest`, `usableEdits`). The helpers that hold logic have unit tests.
- [x] 6.4 Split `mcp-server/src/writ.ts` (1,572) and `format-presets.ts` (940) [A5]. (Part done 7 Dec 2026: `writ.ts` is a barrel over `src/writ/*.ts`. `format-presets.ts` is generated by `scripts/export-format-presets.mjs`, so it stays one file: a split would be lost on the next run. Owner decision, 7 Dec 2026.)
- [x] 6.5 Fix the "in writ-mcp-server" comments in the four generated or copied files and their generator scripts [A2]. (Done 7 Dec 2026: now "in mcp-server". The generator scripts write the same text, checked by running them again.)
- [x] 6.6 Record package approvals: add one line per package in `docs/decisions/` (why, license, checked real) [A12, L4]. (Done 7 Dec 2026: `docs/decisions/package-approvals.md`, 34 packages in `web` and `mcp-server`.)
- [x] 6.7 Tests green before and after each split. No behaviour change in these commits. (Done 7 Dec 2026: web 369, mcp-server 164, deno 253 pass; diff-reviewer found no behaviour change.)

## Phase 7. Operations (branch `chore/ops`)

- [x] 7.1 Add a web app health check (a `/healthz` route or file) and an UptimeRobot monitor that emails you. Needs you for the account [O4].
  - Done and verified on the VM (7 Dec 2026): `/healthz` prints the commit, 404 when the file is missing, `no-store`; UptimeRobot monitor (5 minutes, email) tested with a down alert.
- [x] 7.2 Add a health check to the end of `deploy/deploy.sh`; roll back to the last release if it fails [O5, O6].
  - Done: `deploy/deploy.sh` checks the site and MCP `/healthz`, rolls back on failure. Tested in a sandbox, not on the VM.
- [x] 7.3 Write a rollback script and a runbook in `docs/reference/` (rollback, secret rotation, incident log steps, who to tell) [O6, O12, O13].
  - Done. Solo owner: "Who to tell" lists only you and Supabase support until the first outside user.
- [x] 7.4 Decide how migrations reach the hosted database in a release; add the step (with a backup first) to the deploy flow [O7, D2].
  - Done: step 1 of `deploy.sh` (dry run, your yes, schema and data copy, push). Not run against the hosted database.
- [x] 7.5 Set up a daily encrypted backup of the hosted database plus one cloud copy; run one restore test; record the date [O3, D3, O15]. Needs you for keys and storage.
  - Scripts done and tested in a sandbox: `deploy/backup.sh`, `restore-test.sh`, timer, `docs/reference/backup.md`. Left for you: keys, bucket, repo, `backup.env`, first run, first restore test (record the date in backup.md).
- [x] 7.6 Create staging per 0.7 and add the staging step to the release flow [O1, O2].
  - Decision: production only for now. Reason in `docs/decisions/production-only-for-now.md`. Add staging before the first outside user.
- [x] 7.7 Write the monthly cost and free-limit check into the README; set a reminder [O9].
  - Done: README section "Monthly cost and limit check"; the monthly reminder is set.
- [x] 7.8 Check the `MemoryMax` result on the VM; record it [O10]. Needs you (VM access).
  - Checked 7 Dec 2026: `MemoryMax=419430400` (400 MB), the cap works. Recorded in `docs/hosting.md`.
- [x] 7.9 Add a migration naming rule (next number above the highest) to `CLAUDE.md`; fix the order risk [D7].
  - Done: rule in `CLAUDE.md`. The last migration is now `20261208000000`, so the next one must be later.

## Phase 8. UI and accessibility (branch `fix/ui-a11y`)

- [x] 8.1 Add a stop to every long AI action; pass an `AbortSignal` through `callFunction`; make the server stop safe [U1]. (Done 7 Dec 2026: `callFunction` takes a signal; `useStoppable` and `AiAction` give Stop to chat, Ask Writ, revise, voice edit, image prompts, outline creation, the fix panel's gap searches and re-check, link fetching and every `AiAction`. Section prep already had "Stop after this section". Short saves (apply one edit, library toggle, publish) have no Stop on purpose. Stop ends the wait only: the server may still finish, and each notice says to reload to check; it was not made to cancel the provider call.)
- [x] 8.2 Show a stop notification that names the action and what was left, as in `ui-ux.md` [U2]. (Done 7 Dec 2026: each stop shows a status notice that says what was kept or not changed. Not seen in a browser.)
- [x] 8.3 Replace the ten `window.confirm` calls with the app's own confirm dialog; replace the `window.prompt` copy fallback [U3]:
  - [x] `ChatPanel.tsx:12`, `ui.tsx:28` (copy fallback)
  - [x] `ImagePromptsStep.tsx:66`, `:86`
  - [x] `OutlineStep.tsx:268`
  - [x] `LockBanner.tsx:29`
  - [x] `CardsPage.tsx:85`
  - [x] `AiSettingsPage.tsx:147`
  - [x] `LeaderVoicesPage.tsx:77`
  - [x] `PiecePage.tsx:305`
  - [x] `TeamPage.tsx:90`
- [x] 8.4 Check focus rings in a browser; fix the places that set `outline: none` [U5]. (Done 7 Dec 2026: a global `:focus-visible` ring already existed; the rich editor, the one place that hides it, now has a frame on focus. Not checked in a browser.)
- [x] 8.5 Check every animation for reduced motion [U6]. (Done 7 Dec 2026: a global rule turns off all animation and transition under reduced motion; a dead rule that said otherwise is removed. The spinner is then static.)
- [x] 8.6 Tab through each screen once; check live regions for running, stopped, and error states [U7, U9]. (Done 7 Dec 2026: all 14 screens scanned; every focusable element shows a focus outline; real Tab presses on `/team`, `/library` and the editor; added a "Skip to content" link; stopped and error messages are live regions. Not tested with a screen reader. See `docs/reference/ui-check-2026-12-07.md`.)
- [x] 8.7 Walk each screen for loading, empty and error states; save the result (run `/smoke-test`) [U10]. (Done 7 Dec 2026: loading, empty and error states seen; smoke test of piece SI-0012 on the live site, read-only, all five steps match `writ_check_piece`. Piece states without a test piece (sub-headings, one-section format, all sections written) not checked. See `docs/reference/ui-check-2026-12-07.md`.)
- [x] 8.8 Apply the 0.3 decision to the History page [U8]. (Decision 0.3 is to keep the IDs, so no change.)
- [x] 8.9 Shorten the long error and notice messages [U11]. (Done 7 Dec 2026: the only long user-facing error, "couldn't reach the server", is shorter. The MCP-facing notes in `stepViews.ts` are left as they are.)
- [x] 8.10 Run Lighthouse by hand before the next launch [ui-ux.md]. (Done 7 Dec 2026: sign-in page 90, 100, 100, 63 (LCP 4.0 to 2.7 s); signed-in `/pieces` page, run by the owner, 79, 100, 100, 63. SEO is low by choice: `Disallow: /`, decided 7 Dec 2026. The piece page was not run. See `docs/reference/ui-check-2026-12-07.md`.)

## Phase 9. Docs and legal (branch `docs/restructure`)

- [x] 9.1 Create `docs/specs/`, `docs/reference/`, `docs/decisions/` (one file per decision), `docs/style-guide/` [A7].
- [x] 9.2 Split `docs/decisions.md` (852 lines) into one file per decision, or move it whole to `docs/reference/` with a note [A7].
- [x] 9.3 Rewrite the README as a current guide (run, test, deploy, free limits); drop the "slice" build-log layout [A9].
- [x] 9.4 Replace "Reader contract" with "Scope" in README, docs and code comments (9 places) [P7]. Done in docs. Code strings, golden files, tests and applied migrations keep the old words on purpose.
- [x] 9.5 Expand the project `CLAUDE.md`: how to run, test, deploy; links to `docs/` [A8].
- [x] 9.6 Write one spec per feature built so far, sized small (goal + acceptance criteria) for the active ones; link tests to criteria [S1, T5].
- [x] 9.7 Review `docs/feature-audit.md` and `docs/design-critique.md`: close or move open items [S5].
- [x] 9.8 Write `PRIVACY.md` (what is stored, why, deletion) and terms of service [L1, L6]. Needs you. Drafted 8 Dec 2026 in `PRIVACY.md` and `TERMS.md` (they name admin access). The `[CONFIRM]` marks are filled (8 Dec 2026). Pages `/privacy` and `/terms` and footer links merged (PR 45), deployed and checked live on 9 Dec 2026. The drafts do not claim India-law compliance; that is the 9.10 check with a professional.
- [x] 9.9 Build an account and data deletion flow (spec first), per 0.8 [L2, D8]. 🔒 Spec approved (`docs/specs/account-deletion.md`). (Done 8 Dec 2026: merged in PR 40, then moved to the client owner by `docs/specs/client-accounts.md` steps 4 to 8, PR 43; CI `database` and `e2e` passed; deployed with migrations 20261214 to 20261218; the `writ-erase` timer is installed on the VM, ran by hand with `Erased accounts: 0`, linger on. Checked in the app: the client owner label, `/admin`, the access log, and a test client invite.)
- [ ] 9.10 Check India's data protection law with a professional before launch [L3]. Needs you. Left open on purpose (decided 9 Dec 2026): the privacy notice and terms are live as drafts, with no claim of India-law compliance. Do this check later, before the first outside client.
- [x] 9.11 Add a `LICENSE` that reserves all rights (the repo is public, not open source); check licenses of web packages [L4].
- [x] 9.12 Check `docs/prompts.md` and `skills/content-strategy` for copied text [L5]. (Done 9 Dec 2026, on the owner's word: the text was written by the owner and Claude, with no copying from other repos, courses or people. Not checked by a tool. The skill is a template of the owner's own personal skill.)
- [x] 9.13 (Done 9 Dec 2026: 11 entries written to the brain's `lessons.md` after approval; 3 more were skipped because they already have rules.) Write the lessons: add an entry for each past mistake that needs a rule (reserved word "both", lock bugs, hook comments without ESLint) to the brain's `lessons.md`, after you approve [F2]. Needs you.

## Phase 10. Close out

- [x] 10.1 Run the full suite, lint, `deno check`, Playwright and `npm audit`; record the commands and results. (Done 9 Dec 2026; results in `docs/reference/release-check-2026-12.md`.)
- [x] 10.2 Run `diff-reviewer` on each branch and `secure-reviewer` on phases 3 and 9.9. (Done 9 Dec 2026, by phase because every branch is merged. 10 findings fixed on `fix/review-findings`; the rest are listed with reasons in `docs/reference/release-check-2026-12.md`.)
- [x] 10.3 Walk `definition-of-done.md` for the release; list each item as done, not applicable, or not verified. (Done 9 Dec 2026; table in `docs/reference/release-check-2026-12.md`. Owner still to prove 12 and confirm 20 and 22.)
- [x] 10.4 Re-run this audit; confirm each item above is closed or has a written reason. (Done 9 Dec 2026; see 10.4 in `docs/reference/release-check-2026-12.md`.)
- [ ] 10.5 Write `HANDOFF.md` if the session ends mid-phase (kept out of git).

---

## Checked and closed, no work needed

- Keyword field label (U4): it has a visible label.
- Local model address check (X11): it already uses `assertPublicHost`.
- Migration edits (D4): both were pre-apply or comment-only.
- RLS, `search_path` and function grants (X17): sound.
- `any` types (S-1): none in use.
