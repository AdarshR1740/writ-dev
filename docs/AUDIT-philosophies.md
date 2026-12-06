# Writ audit against the coding philosophies

Date: 2026-12-06. Scope: app code (`web/`, `supabase/functions/`), MCP server (`mcp-server/`), migrations, tests, CI and git workflow, deploy files.
Left out: untracked `video/` and `.claude/launch.json`.
Standard used: strict for auth, database and personal data; standard elsewhere (README of the philosophies).
Method: reading code and config, grep sweeps, and one test run. This is a list of issues only. Nothing is ranked or fixed.

## What was run

| Command | Result |
|---|---|
| `cd web && npm run typecheck` | Pass |
| `cd web && npm test` | Pass, 18 files, 115 tests |
| `cd mcp-server && npm test` | Pass, 7 files, 152 tests |
| `npm audit --omit=dev` in `web/` | 0 vulnerabilities |
| `npm audit --omit=dev` in `mcp-server/` | 1 critical: `cross-spawn` 7.0.0 to 7.1.0 (Windows command and argument injection). `npm audit fix` is offered |
| `deno check` on edge functions | Not run. Deno is not installed here |
| oxlint | Not run. Not installed in the repo |

Not verified: edge function behaviour, the running app, the deployed server, backups, anything on the VM or Supabase cloud.

Each issue below names the philosophy file it breaks.

---

## 1. Git workflow (`git-workflow.md`)

- G1. Almost all work is committed straight to `main`. The first-parent history of `main` has 52 commits; 50 are direct commits and only 2 are merges. Rule: every feature goes through a pull request. (Verified.)
- G2. No pull request flow is visible in the repo. No CI runs on a pull request, so "CI must pass before merge" cannot hold (see C1).
- G3. No evidence that `main` is protected on GitHub (no direct pushes, CI required). Not verifiable from the repo. Needs a check on GitHub.
- G4. No commit message follows `type: short description`. All 58 commits fail the pattern (for example "Add Image prompts step: ..."). Rule: `feat`, `fix`, `docs`, `test`, `chore`.
- G5. Several commits do more than one thing (for example "Sub-headings as section rows, phase 1a: levels, shared assembly, completion rule"; "Writing page: Clear text in a menu, remembered points panel, progress line, icon toolbar"). Rule: one commit does one thing.
- G6. Four old branches remain: `agy/delete-piece-mcp`, `agy/delete-piece-sql`, `agy/delete-piece-web`, `agy/image-prompts`. Rule: delete branches after merge. Verified: none is ahead of `main` (`git branch --no-merged main` is empty). The three `delete-piece` branches point at commits already in `main`, but no delete-piece code exists in `main`, so that work was never committed. It may be lost or still sit in the missing worktree folders (see G7).
- G7. Four worktrees point to a path that no longer exists (`D:/projects/writ-dev.agy/...`, all marked prunable).
- G8. Branch names `agy/...` do not follow `feat/`, `fix/`, `docs/`.
- G9. `mcp-server/HANDOFF.md` is tracked in git. `.gitignore` lists `HANDOFF.md`, but the file was committed earlier. Philosophy: `HANDOFF.md` stays out of git.
- G10. `video/` and `.claude/launch.json` are untracked and not ignored. They show in `git status`.

## 2. CI and automation (`testing.md`, `security.md`, `maintenance.md`, `code-style.md`, `deployment.md`)

- C1. There is no CI at all. No `.github/` folder, no workflow. Rules broken: tests run in CI on every push; a failing test blocks the merge; server code gets type checks in CI; lint runs in CI.
- C2. No lint or format tool. oxlint is the chosen tool and is not set up. No format tool either.
- C3. Two `eslint-disable-next-line react-hooks/exhaustive-deps` comments exist (`web/src/components/SectionPrep.tsx:304`, `web/src/lib/useLoad.ts:25`) but ESLint is not installed. The comments do nothing and hide two unchecked hook dependency lists.
- C4. No vulnerability scan in CI (`npm audit`). No GitHub Dependabot. No GitHub secret scanning evidence.
- C5. No axe accessibility check in CI. No Playwright. No E2E tests (see T3).
- C6. Edge function type check exists only inside `cloud-setup` (commit b57fb73). It is not in CI.
- C7. No CI job timeout setting (nothing to set, since there is no CI).
- C8. `deploy/deploy.sh` runs tests and the build on the VM, so tests gate the deploy, but nothing gates a merge.

## 3. Testing (`testing.md`)

- T1. No tests for the edge functions (about 6,000 lines in `supabase/functions/`, including `ai/writing.ts` at 2,154 lines). Rule: integration tests for APIs.
- T2. No tests for any React component or page (0 test files in `web/src/components` and `web/src/pages`; 11,468 lines). Only `web/src/lib/` has tests (18 files).
- T3. No E2E tests. The `/smoke-test` command is a manual walkthrough, not an automated test.
- T4. No database tests. 31 tables, many security-definer functions, edit-lock triggers and RLS policies have no automated test. Rule: CI builds a fresh database from the migrations.
- T5. No test-first evidence. Specs with acceptance criteria do not exist (see S1), so tests cannot be traced to criteria.
- T6. No seed command. `supabase/config.toml` has the seed block but there is no `supabase/seed.sql`. `scripts/reset-piece.sql` is the only reset helper and it resets one piece, not the dev data.
- T7. These `web/src/lib` files have no test of their own: `clientId`, `files`, `format`, `links`, `sections`, `session`, `showCosts`, `supabase`, `types`, `useLoad`. Of these, `files`, `format`, `links`, `sections`, `session`, `showCosts`, `useLoad` and `types` are imported by no test at all. `clientId` and `supabase` are imported by two test files. (Verified.)
- T8. The Deno copy of the shared logic and the web copy are not tested against each other (see A1).
- T9. The README "Checks" section lists only the web checks. It does not mention the MCP server tests.
- T10. README says the edge functions "haven't been run against a real model API yet, and nothing has run on a hosted Supabase project". This is out of date (the app is hosted), so the stated verification level is unclear.

## 4. Security (`security.md`)

Rule: validate all outside input at the edge with a schema.
- X1. The edge functions use no schema library. 53 uses of `String(body.x ?? "")` and similar casts. No Zod or equivalent. Applies to `ai`, `research`, `publish`, `provider-keys`, `fetch-url`.
- X2. `provider-keys/index.ts` and `fetch-url/index.ts` read `body` with a cast, not a schema.
- X3. `requireRole` checks only that `companyId` is a non-empty string, not a UUID.
- X4. Dependency pinning: both `package.json` files use `^` ranges. Lockfiles are committed. Rule: pin versions. Only `docx` is pinned exactly. Edge functions pin `@supabase/supabase-js@2.118.0` by URL, but `mcp-server` uses `^2.119.0` and `web` uses `^2.118.0`, so three versions are in play.
- X5. `scripts/cloud-setup.*` and `dev.sh` run `npx -y supabase@2` (unpinned major, auto-install without asking).
- X6. `mcp-server` has a critical `cross-spawn` advisory (see "What was run").
- X7. CORS is `Access-Control-Allow-Origin: *` on every edge function (`_shared/cors.ts`). All calls need a bearer token, so risk is low, but it is wider than needed.
- X8. `console.error(err)` in `_shared/cors.ts` logs the full error object. Rule: never log secrets or decrypted personal data. Errors from provider calls or database rows may carry such data. No check exists.
- X9. Logs are plain `console.error` strings, not structured JSON (`deployment.md` wants structured logs). The MCP server uses its own `log()` helper (also plain text).
- X10. `assertPublicHost` resolves DNS first, then `fetch` resolves again. A hostile DNS answer between the two steps could point at a private address (DNS rebinding). Applies to `fetch-url`, `publish` and local-model checks. IPv6 private ranges are only partly covered (`::ffff:` is blocked by prefix; other mapped or special ranges are not listed).
- X11. (Checked, no issue.) The `local` AI provider takes a user-given `base_url`. Both `verifyKey` and the model call in `_shared/llm.ts` run `assertPublicHost` first. The DNS gap in X10 still applies to it. This also means a local model on the user's own machine cannot be used through the hosted app (by design).
- X12. MCP server (`http.ts`): the token cache keeps tokens in memory in a Map keyed by the raw token. There is no rate limit per IP or per user on requests. There is only a 10-session cap per user.
- X13. MCP stdio mode needs `WRIT_EMAIL` and `WRIT_PASSWORD` in the environment (`mcp-server/.env.example`). A real password is held in an env file on the writer's machine. The philosophy allows env vars but prefers hosted auth. The hosted OAuth mode exists, so the password mode could be dropped. **Resolved: dropped in checklist item 3.11.**
- X14. `claimsOf` reads JWT claims with no signature check. It runs only after Supabase accepts the token, as the comment says, but the order is enforced only by code layout.
- X15. `SECURITY.md` is missing. The philosophy wants it for products with users (`architecture.md`).
- X16. No `secure-reviewer` record. No evidence the auth, shell, file-path and input code was reviewed by that subagent before commit.
- X17. SQL migrations were checked for the main risks and looked sound: all 31 tables have RLS, all `security definer` functions set `search_path`, and the helper functions are revoked from clients. No issue here (listed so the check is on record).

## 5. Database and migrations (`database.md`, project `CLAUDE.md`)

- D1. No CI step builds a fresh database from the migrations and checks it matches the code (see T4).
- D2. No backup step before a migration in production. `deploy.sh` does not run migrations at all, so there is no written release step for them in the deploy script (`cloud-setup` applies them).
- D3. No documented backup or restore for the hosted database. See O3.
- D4. (Checked, low risk.) Only 2 of 36 migration files were ever edited after their first commit. `20261129000000_edit_locks.sql` was fixed the same day (commit 8e6d775) because it failed on a reserved word, so it was not applied. `20261102000000_foundation.sql` had a comment-only change on 2026-11-03. Neither is a rule break in practice. Whether the hosted database had applied either file cannot be seen from git.
- D5. Some migrations are "audit fixes", "remove gap research", "clear research" and "save outline removes section research". This is churn rather than a rule break, but the two-step column rule (add, ship, drop later) is not visible in them. Not checked line by line.
- D6. No `begin` / `commit` in any migration file. Supabase runs each file as one unit, so this is probably fine. Not verified.
- D7. (Verified.) The last migration is named `20261207000000` while today is 2026-12-06. A migration created today with a date-based name would sort before it and apply in the wrong order on a fresh database. Next migration must use a number later than `20261207000000`.
- D8. No data deletion path for a user who leaves. Only `memberships` can be deleted. There is no "delete my account" flow (see L2).

## 6. Architecture and layout (`architecture.md`)

- A1. The same logic is copied in more than one place. `web/src/lib/assemble.ts` and `supabase/functions/_shared/assemble.ts` hold one shared rule; the server copy also has `outlinePrefix` and `OUTLINE_LEGEND`, which the web copy lacks. Both only say "keep the two in step" in a comment, and no test compares them. `stepViews.ts` is copied between `web/` and `mcp-server/` (a sync test exists). `mcpTools.generated.ts` is generated and copied.
- A2. Generated file headers and comments still say "in writ-mcp-server" (`web/src/lib/mcpTools.generated.ts:1`, `web/src/lib/stepViews.ts:6`, `mcp-server/src/docs-build.ts:114`, `mcp-server/src/step-views.ts:9`). The server now lives in `mcp-server/`.
- A3. `OutlineStep.tsx` is 1,709 lines. `OutlineStep()` is 696 lines, `FixPanel` 350, `AnalysisPanel` 278. Rule: functions stay short enough to read on one screen. Also `WritingStep.tsx` 804 lines and `ResearchStep.tsx` 620.
- A4. `supabase/functions/ai/writing.ts` is 2,154 lines. Eight `prepare...` functions are 100 to 148 lines each.
- A5. `mcp-server/src/writ.ts` is 1,572 lines. `format-presets.ts` is 940 lines.
- A6. Logic sits inside components, not in `web/src/lib/` (as `OutlineStep.tsx` shows). This works against "put logic in `lib/`, not in components, so it can be tested without a screen".
- A7. `docs/` layout does not match `architecture.md`. There is no `docs/specs/`, `docs/reference/`, `docs/decisions/` (one file per decision) or `docs/style-guide/`. Instead: one `decisions.md` of 852 lines, plus `philosophy.md`, `prompts.md`, `brand.md`, `design-critique.md`, `feature-audit.md`, `hosting.md`.
- A8. `CLAUDE.md` holds only the migration rule. It has no links to `docs/` and no project rules for run, test, deploy.
- A9. README is long (294 lines) and organised by build "slices" (Slice 1, 2, 3) and "Known limits of this slice". It reads as a build log, not a current guide.
- A10. `edge_runtime` and functions have no `deno.json`. Versions are set per import (`npm:@supabase/supabase-js@2.118.0`). Works, but is a second way of pinning.
- A11. TypeScript versions differ: web `^5.9.3`, mcp-server `^7.0.2`. Different `@types/node` use too. This is a mismatch with the "same stack looks the same" rule.
- A12. Package additions were not recorded as approved. Rule: ask before adding any package. Not checkable from the repo. `docx`, `mammoth`, `pdfjs-dist`, `papaparse`, `diff` and the Tiptap set are in `web/package.json`; no note says each was approved or checked as real.

## 6b. Code style (`code-style.md`)

- S-1. `strict` is on in both `tsconfig` files. Good. `any` is not used (the 5 grep hits were `Company[]` and a comment). No issue.
- S-2. `.catch(() => {})` and `.catch(() => undefined)` swallow errors silently in these places: `web/src/components/ChatPanel.tsx:81`, `ImagePromptsStep.tsx:51`, `Revise.tsx:64`, `supabase/functions/_shared/call-locks.ts:52`, `supabase/functions/publish/index.ts:38`, `_shared/llm.ts:379` and `:402`. Rule: never swallow an error silently. Some are deliberate (best-effort logging) but no comment says why.
- S-3. A `catch` that ignores the error and returns a default exists in `Links.tsx:30`, `ResearchStep.tsx:36`, `OutlineStep.tsx:1118` and `:1126` ("storage unavailable"). Some have a reason in a comment. Not all.
- S-4. A few `console.error` calls in edge functions log and continue ("usage insert failed", "event insert failed", "prompt overrides lookup failed"). The user never learns the usage record or event was lost.
- S-5. Error messages are free text. There is no error code field in edge function replies except `edit_locked`. See P1.
- S-6. `web/src/lib/session.tsx` and `useLoad.ts` hold React hooks logic with the hook-rule comments above.

## 7. API design (`api-design.md`)

- P1. Edge functions return `{ "error": "message" }`. The rule wants one format with a code, a plain message and a field name. Only the edit-lock reply has a `code`.
- P2. The unknown or server-error path says "Something went wrong on the server. Try again." (`_shared/cors.ts:31`). The UI rule says never show "Something went wrong" alone. Same text in `web/src/lib/supabase.ts:71`, `mcp-server/src/http.ts:160` and `mcp-server/src/server.ts:24`.
- P3. The edge functions have no written contract. `mcp-server` has `TOOLS.md`, `COMPATIBILITY.md` and `contract/mcp-contract.json` (good). No equivalent for the 5 edge functions and their `task` and `action` names.
- P4. One function (`ai`) is a dispatcher on `body.task`, with many tasks. Adding or changing a task has no version or notice path. Compatibility is not tracked for the web app and the functions together.
- P5. No paging on list endpoints was checked. The web app reads tables through PostgREST with `.select()`. Large lists (History, Library, Cards, pieces) have no stated limit. Not verified per page.
- P6. `PieceHistory.tsx:23` builds a PostgREST filter by joining a string: `` .or(`from_piece.eq.${piece.id},to_piece.eq.${piece.id}`) ``. The id comes from the app's own data, so risk is low, but it is string-built query syntax. Rule: never build queries by joining strings.
- P7. `README.md` calls step 2 "Reader contract". The UI and commit 74cc0b6 renamed it "Scope". 9 mentions of "Reader contract" remain in docs, README and code.

## 8. UI and UX (`ui-ux.md`)

- U1. Running-action rule: a stop button should appear while an AI action runs, with a notification after a stop. Only `SectionPrep.tsx` has a stop ("Stop after this section"). The other AI actions (checks, drafts, research, analysis, Fix it, Revise, image prompts, Ask Writ) have no stop. `callFunction()` has no `AbortSignal`, so a call cannot be cancelled from the browser.
- U2. No stop notification text of the form "Stopped. 3 of 8 sections were checked; none were changed." Not found in code.
- U3. Native `window.confirm` and `window.prompt` are used for 10 confirmations (`CardsPage`, `AiSettingsPage`, `LeaderVoicesPage`, `TeamPage`, `PiecePage`, `LockBanner`, `OutlineStep`, `ImagePromptsStep`). The app also has its own Modal and a confirm dialog (commit 58bbbb4). Two styles of confirmation. The native ones are not styled, cannot name the action in a button, and `window.prompt("Copy this text:")` is used as a copy fallback in `ChatPanel.tsx:12` and `ui.tsx:28`.
- U4. (Checked, no issue.) The keyword field at `OutlineStep.tsx:49` sits inside a `<label>` with visible text "Primary keyword". The placeholder is extra. Removed as a finding.
- U5. Focus rings: only 3 `focus-visible` rules in `app.css`. Some editors set `outline: none` (`.doc-surface textarea.doc:focus`, `.rich-body .ProseMirror`). Rule: the focus ring is always visible. Not checked in a browser.
- U6. Reduced motion is handled in two places in `app.css` (lines 108 and 451). Other animations were not checked one by one.
- U7. Live regions exist (21 uses of `aria-live` or `role=status/alert`). Not every running or error state was checked.
- U8. Internal IDs are shown to users. The History page is titled "Every piece by its ID", has an "ID" column and a "Search by ID or title" box. Rule: no internal IDs unless needed. The codes (`code v1`) look like user-facing piece codes, not database UUIDs, so this may be intended. Needs a decision.
- U9. Contrast, tab order and colour-only status were not measured. No automated or manual record of an accessibility pass.
- U10. Loading, empty and error states per screen were not walked through. Only the `/smoke-test` command exists for that, with no saved result.
- U11. Some copy is long and hard to read (for example the "Couldn't reach the server, so nothing was saved by this step..." message in `web/src/lib/supabase.ts`). Not a rule break by itself. Listed for the readability pass.

## 9. Deployment and operations (`deployment.md`, `incident-response.md`)

- O1. No staging environment. `deploy.sh` goes from `origin/main` to production on the VM. Rule: staging first for products with real users.
- O2. No automatic deploy after CI and no manual production step after staging. Deploy is one manual script.
- O3. No backup plan in the repo: no daily encrypted backup, no cloud copy, no restore test. `hosting.md` has no backup text.
- O4. No uptime monitor (UptimeRobot). `/healthz` exists on the MCP server only. The web app has no health check. No alert path.
- O5. `deploy.sh` does not run a health check after the switch. It restarts the MCP service and says "Now serving".
- O6. Rollback is manual: switch `/srv/writ/current` back to one of the last three releases. It is one step, but it is not scripted, and a database change cannot be rolled back with it.
- O7. `deploy.sh` does not apply database migrations or check that the database matches the code being served. A web release can go live before its migration.
- O8. `deploy.sh` runs `npm ci && npm test && npm run build` on a small shared VM (`MemoryMax=400M`; jobdeck shares the machine). `hosting.md` mentions a swap workaround for out-of-memory builds.
- O9. Free-tier limits are written in `hosting.md` (Oracle) and the README mentions the Supabase 7-day pause. Costs are not reviewed on a schedule. No monthly cost check is recorded.
- O10. The MCP service `MemoryMax=400M` may be ignored by a user service (the doc says so). The doc tells you to check by hand.
- O11. `deploy/writ.caddy` serves the site on a `duckdns.org` name. No security headers (CSP, HSTS, `X-Content-Type-Options`, frame options) are set in the Caddy block.
- O12. No incident log or runbook. Rule: strict products have a runbook in `reference/`.
- O13. Secrets live in `/etc/writ/config.js`, `/srv/writ/mcp.env` and Supabase secrets. How they are rotated is not written down. `KEY_ENCRYPTION_SECRET` rotation would break every saved provider key (the code has no re-encryption path or key version field).
- O14. `crypto.ts` stores the iv and ciphertext but no key id. Rotation needs a migration of all rows.
- O15. Backups would hold encrypted keys but the key is kept in the same Supabase project secrets. Not written down where the key copy lives.

## 10. Legal and compliance (`legal.md`)

- L1. No privacy policy (`PRIVACY.md`) and no terms of service. The app holds user emails, names, writing and API keys for other users.
- L2. No account or data deletion flow. A member can leave a company, but the profile and the pieces stay.
- L3. No check of India's data protection law recorded.
- L4. No `LICENSE` file for the repo. No package license check recorded for the new packages.
- L5. Prompts and text copied from others: `docs/prompts.md` and `skills/content-strategy` were not checked for source or licence.
- L6. WordPress application passwords and AI provider keys are stored (encrypted). The spec for what is stored and why does not exist (see S1).

## 11. Spec and planning (`spec-and-planning.md`, `ai-workflow.md`)

- S1. No specs. No `docs/specs/` folder. `docs/decisions.md` records decisions after the fact (§18 "how each decision was implemented") and is not a spec with acceptance criteria.
- S2. No record that a plan-reviewer subagent reviewed any plan before code.
- S3. No record that `diff-reviewer` or `secure-reviewer` reviewed past commits. Not checkable from git. Needs the user to say.
- S4. Commits by "Claude" (early) and "Adarsh" use different message styles. Co-author lines are not on all commits. Minor.
- S5. `docs/feature-audit.md` and `docs/design-critique.md` exist. They look like earlier audits. Open items in them were not compared with the code in this pass.

## 12. Definition of done and lessons (`definition-of-done.md`, `lessons.md`)

- F1. No pull request, so items 19 to 22 (PR with green CI, staging check, rollback steps current, health check and backup) cannot be shown for past releases.
- F2. No record of lessons or rules written after mistakes in the repo. Only one project rule exists in `CLAUDE.md` (migrations). Past fixes such as the reserved word "both", the lock bugs and the vitest bump show mistakes that had no rule written.
- F3. `HANDOFF.md` handling: see G9.

---

## Things that already match the philosophies

- Strict TypeScript in web and mcp-server. No `any`.
- Tests next to code in `web/src/lib` and `mcp-server/src`. All 267 pass.
- Lockfiles committed. `web/` has no known vulnerabilities.
- RLS on all 31 tables. Security-definer functions set `search_path`. Internal functions are revoked from clients.
- AES-256-GCM for stored API keys. Keys are never returned to the browser.
- MCP server contract is generated and tested (`TOOLS.md`, `COMPATIBILITY.md`, `contract/`).
- `.env.example` files exist. `.env` is git-ignored.
- Live regions and `prefers-reduced-motion` are used in many places.
- Deploys keep the last 3 releases and switch by symlink.

## Open questions for you (for the fix pass)

1. Should the MCP stdio mode that uses `WRIT_EMAIL` and `WRIT_PASSWORD` stay, or should only the hosted OAuth mode remain? (X13) Answered: only hosted OAuth remains (3.11).
2. Are the History page IDs meant for users? (U8)
3. Were `diff-reviewer`, `secure-reviewer` or plan reviews ever run on past work? (S2, S3)
4. Is `main` protected on GitHub? (G3)
5. The `delete-piece` work is not in `main` and the branches hold nothing extra. Was it meant to be built? Is it still in the missing `D:/projects/writ-dev.agy/` folders? (G6, G7)
