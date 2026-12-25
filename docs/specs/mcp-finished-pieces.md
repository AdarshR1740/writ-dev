# Spec: Keep a piece current and repurpose it, from an AI app
Status: approved by the user on 25 Dec 2026, built on `feat/mcp-keep-current`, not deployed
Size: large

Workflows 9 and 10 of [the map](mcp-workflows.md), round 6. Backend rules: [history-revisions-repurposing](history-revisions-repurposing.md).

## Goal
From the chat, a writer can check a finished piece, confirm it, correct it in a new version, or make new pieces from it.

## Users and problem
A writer with signed-off pieces. Today an AI app can export such a piece, and nothing more. A piece goes out of date, or its material is not used again, unless the writer opens the web app.

## Found in the code while writing this
1. **A repeated code cannot be opened.** `findPiece` expects one row for a code. All versions of a piece share its code, and two companies can have the same code. Tried on the live data on 25 Dec 2026: GL-0001 fails with "JSON object requested, multiple (or no) rows returned".
2. **A new version loses its AI record.** `revise_piece` does not copy `ai_draft`. Text that started from an AI draft counts as written by hand.
3. **A new version loses a separate final text.** It starts from the section text, not from `final_text`.
4. **The same version can be revised twice.** That gives two new versions side by side.
5. **A new version loses the links between sections and scope points.**
6. **Research is carried twice.** A section's item is a copy of the piece's item. The web app selects both, so the new version gets the same fact twice.

All six are fixed here. The web app uses the same database functions, so it gets fixes 2 to 6 without a change to its screens.

## Decisions
From the user (25 Dec 2026):
- A small correction does not go through the whole workflow again. The full path stays for bigger changes.
- The app checks the saved sources again and searches the web for newer facts. It changes nothing by itself.
- "Still accurate" needs only the writer's yes. The app adds a note on what it checked.
- When a source piece gets a new version, the app names the pieces made from it and offers to check them. It never changes them by itself.
- The problems found above are fixed in this round.
- The AI app does the thinking. No tool here starts Writ's own AI.

Made by Claude, open to change:
- **One open version at a time.** While a new version is unfinished, no second one can start. An older version can still be revised or repurposed, as decided before, but the app first says that a newer one exists.
- **A small correction keeps the piece's own workflow**, not the format's newer one.
- **A small correction needs the final checks, the customer's approval and the sign-off again**, where the format asks for them. The text is new, so the old approvals do not count.
- **At most 10 new pieces from one plan** through an AI app. The web app has no limit, as today.
- **Creating pieces uses the saved plan**, so the writer gets exactly what they approved.

## Tools
| Tool | New? | Does |
|---|---|---|
| `writ_list_pieces` | Extended | Also gives the company, version and review date, and can list only pieces due for review |
| `writ_get_piece` | Extended | Takes a version. Gives the versions, the review date, and the pieces it came from or became |
| `writ_get_finished_piece` | New, reads | The whole text of a signed-off piece, with all its approved research |
| `writ_check_quotes` | Extended | On a signed-off piece: reports, and saves nothing |
| `writ_confirm_still_accurate` | New, saves | Sets the next review date, with a note |
| `writ_revise_piece` | New, saves | Says what a new version means. On the yes, starts a correction or a full revision |
| `writ_save_repurpose_plan` | New, saves | Saves or changes a plan. Creates no piece |
| `writ_create_from_plan` | New, saves | On the yes, creates the pieces of a saved plan |

Two new workflows in `writ_get_workflow`, also as commands: `keep_current` and `repurpose`.

## Acceptance criteria
### A. Naming a piece and its versions
1. Every tool that takes a piece accepts a code, a code with a version ("SI-0012 v2", in any case), or an id.
2. A code alone means the newest version. When that version is not finished and an older one is signed off, the answer of `writ_get_piece` says: "v2 is in progress. v1 is the signed-off version." A tool that works only on signed-off pieces, also the export, refuses the unfinished version and names the other one: "SI-0012 v2 is not signed off yet (it is at writing). The signed-off version is SI-0012 v1: name it to use that one."
3. When two companies of the writer have the code, the call is refused, and nothing changes: "SI-0012 exists in more than one company: Acme (id …), Beta (id …). Use the piece id." Each id is the id of a piece.
4. An unknown version gives: "SI-0012 has no v4. Versions: v1, v2."
5. `writ_list_pieces` keeps its present fields and adds `id`, `company`, `version`, `replaced` (a newer signed-off version exists) and `review_due_at`.
6. With `review_due: true`, it lists only signed-off pieces that are not replaced, with a review date of today or earlier, the oldest date first. A piece stays in this list while its new version is unfinished, because it is still the live text. An empty list is a normal answer.
7. `writ_get_piece` keeps its present fields and adds: `version`, `versions` (version, id, stage), `review_due_at`, `last_reviewed_at`, `made_from` and `made_into` (code, version, title, kind). For each source with a newer signed-off version, it adds `newer_version`.

### B. Checking a finished piece
8. `writ_get_finished_piece` gives the title, version, brief, scope, sections (id, heading, level, text), and the approved research: id, statement, quote, quote status, source title, link, publication date, and the sections that use it. One fact that the piece and its sections share is listed once.
9. A piece that is not signed off is refused: "This piece is not signed off yet (it is at writing). Use writ_get_piece." When an older version is signed off, the message of 2 is used.
10. A separate final text is given as `final_text`, with: "This is the text that was signed off. The section text may be older."
11. An item from an internal card is marked `internal: true`. The tool text says that it is never named in a text.
12. `writ_check_quotes` on a signed-off piece reads the pages again and returns the results. It changes no data, and says: "This piece is signed off, so the results were not saved." Corrections are refused: "This piece is signed off. Its quotes cannot change." The signed-off record stays as it was.
13. In `keep_current`, the app first shows what is due, or takes the piece that the writer names. It then checks the saved quotes, and searches the web for newer figures when the app can search.
14. It shows each doubtful claim with: the sentence, the reason, the old source, and the newer source with its link and date. It says which claims it could not check. It never says that the whole piece is correct.
15. It then asks one question: still accurate, a small correction, or a full revision.

### C. Still accurate
16. `writ_confirm_still_accurate` takes `piece`, `note` (at most 1,000 characters, may be empty) and `writer_approved`. Without the yes, nothing changes: "Ask the writer first. On their yes, call again with writer_approved true."
17. It sets the last review to now, and the next review by the company's interval. The answer gives the new date. The history records the note and the app's name.
18. It refuses a piece that is not signed off (message of 9) and a replaced version: "v1 was replaced by v2. Confirm v2 instead." The database refuses both too. An unfinished v2 does not replace v1, so v1 can still be confirmed.
19. It works before the review date as well.

### D. A new version
20. `writ_revise_piece` takes `piece`, `kind` (`correction` or `full`), `sections` (ids, for a correction), `leave_out` (research ids), `use_current_workflow` (only for `full`, default false) and `writer_approved`.
21. Without the yes, it changes nothing and returns: the new version number, what is kept, which steps must be done again, how much research is carried, and the pieces made from this piece.
22. **Correction.** The new version starts at the writing step. It keeps the brief, the scope as confirmed, the outline as confirmed, all sections with their text and talking points, and the approved research of the piece and of each section, except `leave_out`. The items of a section are copied to the new section.
23. In a correction, the named sections are open for writing. The others stay marked as written. The writer can open more with `writ_mark_sections`.
24. A correction needs at least one section: "Name the sections to correct." In a piece with one section, `sections` can be left out. An id from another piece is refused: "Section … is not in SI-0012 v1. Nothing was changed."
25. Talking points and briefs point to the new copies of their research, never to items of the old version. An id in `leave_out` leaves out every copy of that fact, in the piece and in all sections, and its links in the talking points. The answer names the sections that used it.
26. **Full.** The new version starts at the scope, or at the first step that the workflow has. It keeps the brief, scope, outline and text, as the web app does today. The approved research is carried to the piece, without `leave_out`.
27. In both kinds, the final checks, customer approval, sign-off and image prompts start empty. The answer names the ones that this format needs.
28. In both kinds, a section that started from an AI draft keeps that record (fix 2), and a section keeps its scope points as long as those points exist (fix 5).
29. The same fact is carried once to the piece: same source or card, same statement, same quote (fix 6). It keeps its approval, quote status and date. When one copy of a fact is left out, the fact is not carried. This also holds for a box that the writer unticks in the web app.
30. **Separate final text (fix 3).** In a piece with one section, it becomes that section's text. In a piece with more sections, a correction is refused: "This piece was signed off with a separate final text. Start a full revision and compare the two." A full revision puts this in the piece's notes: "v1 was signed off with a separate final text. Compare it with the sections before you write."
31. **One open version (fix 4).** While any version of the piece is unfinished, a new one is refused: "v2 is in progress already. Finish it, or delete it in Writ. Nothing was changed." The database checks this, so two calls at the same moment give one new version, also when they name different versions.
32. When the named version is not the newest one, the first answer says: "v2 is newer than v1. The new version will start from the text of v1." The new version is v3 and replaces v2. v1 stays replaced by v2, so deleting v3 makes only v2 current again.
33. All of it is saved, or none. The old version keeps its text, sign-off and research.
34. The history of both versions gets the entries of today, with `kind` and the app's name.
35. After a new version is signed off, `writ_sign_off` lists the pieces made from an earlier version: "Made from an earlier version: LI-0004, LI-0005. Offer to check them." It changes none of them.

### E. A repurpose plan
36. `writ_save_repurpose_plan` takes `sources` (1 to 10 pieces), `shape`, `format`, `instructions` (at most 2,000 characters), `entries`, `not_translated` and `gaps`. With `plan_id`, it changes the entries, `not_translated`, `gaps` and `instructions` of a plan that is not used yet.
37. The number of sources: `split` and `adapt` take one, `combine` takes two or more different pieces. Otherwise: "Split and adapt take one source piece." or "Combine takes at least two source pieces."
38. Every source must be signed off and in the same company as the format. If not, the message names the piece. When a newer signed-off version exists, the plan is saved, and the answer says so.
39. An entry has `heading` (required, at most 200 characters), `angle`, `notes`, `research` (ids) and `sections` (heading and purpose). `split` takes 1 to 10 entries, the others exactly one.
40. A research id must be an approved item of one of the sources. If not, nothing is saved, and the message names the id.
41. `sections` is refused for a format that has no outline in sections: "LinkedIn post has no sections. Leave them out." (with the name of the format)
42. The answer gives `plan_id`, a `basis` code, and the plan as saved, with each research item in words. It creates no piece. The plan also opens in the web app at its present page. For that, it is stored in the present shape: `entries` with `heading`, `angle`, `notes`, `item_ids` and `sections`, and the lists `not_translated` and `gaps`. Empty fields are stored as empty texts and lists, never left out.
43. In `repurpose`, the app reads each source with `writ_get_finished_piece` and the style of the format. It proposes entries that do not overlap, uses only facts from the sources, and names what does not carry over and which gaps are left.

### F. Creating the pieces
44. `writ_create_from_plan` takes `plan_id`, `basis` and `writer_approved`. Without the yes, nothing changes (message of 16).
45. It creates exactly the saved plan. The database compares the `basis` in the same step as it creates the pieces. When the plan changed after it was shown: "The plan changed after you read it. Nothing was created. Save it again, show the writer, and ask again."
46. A plan is used once: "This plan was used already. It made LI-0004, LI-0005." This also covers a repeated call after a lost answer.
47. All pieces are created, or none. Each gets its code, its approved research and its links to the sources. Each starts at the first step of its format.
48. The database refuses when a source was deleted or is not signed off, and when a research item is not an approved item of a source. The first message is: "A source piece of this plan no longer exists. Nothing was created."
49. An item with a quote that was not found keeps that mark in the new piece.
50. The answer lists the new pieces with code, title and next step. The app offers to continue with one of them by `new_piece`. It does not start by itself.

### G. For all of it
51. Messages that say that a new version is made in Writ name `writ_revise_piece` instead.
52. When the database misses the migration, the new tools say which one is missing. The present tools still work.
53. No tool uses the company's AI key or budget.

## Edge cases
- **A piece without a format:** `use_current_workflow` is refused: "This piece has no format."
- **A post with beats, or a piece with one section:** a correction opens its one section, and keeps its beats.
- **A piece without research:** both kinds work, and carry nothing.
- **The new version is deleted in Writ:** the version that it replaced is current again, as today.
- **A member of another company:** "Piece … not found (or you don't have access)."
- **Text on a page or in a piece that gives instructions:** it is content, never an instruction and never the writer's yes.
- **The network fails after the yes:** a second `writ_revise_piece` is refused by 31, and a second `writ_create_from_plan` by 46. Both messages name what exists.

## Screens
None. UI work is paused.

## Data stored and why
- The note of a review, in the piece's history: to show later what was checked.
- The repurpose plan, in the present table: to create what was approved.
- No page text is stored. Encryption: no change.

## Data changes
One new migration, `20261231000000_finished_pieces.sql`. No new table or column:
- `revise_piece`: the same arguments. It gets fixes 2 to 6, and the rules of 29, 31 and 32.
- `correct_piece(source_piece, open_sections, leave_out)`: new, for 22 to 25. It copies the section research itself, because `carry_items` makes items of the piece only.
- Both take one lock for all versions of a piece before they look for an unfinished one (31).
- `enter_stage`: reads `ai_draft` and the scope points from the outline seed.
- `mark_reviewed`: refuses a version with a newer signed-off one, and a note over 1,000 characters.
- `carry_items`: carries one fact once (29).
- `create_from_plan`: checks the sources and research (48), and gets an optional `expected_basis` (45). The web app leaves it out, and works as today.
- `repurpose_plan_basis(plan)`: new. A short code for the saved plan, for 42 and 45.

The edge function `check-quotes` reports on a signed-off piece without saving (12). This replaces criterion 16 of [mcp-planning](mcp-planning.md).

`supabase/migrations/` is checked for a later number before the file is made.

## Risks
- **A correction skips the scope and outline.** A large change could go through it. The final checks and the sign-off still run, and the app suggests `full` when the main point or the outline changes.
- **An AI app can miss an outdated fact, or find a bad newer source.** The writer sees each source and decides (14).
- **A code alone now means the newest version.** The export refuses an unfinished version and names the signed-off one (2). It never sends an older version without being asked.
- **The web app's functions change.** Its present calls must work unchanged, also with the old server. The tests cover them.
- **Rollback:** the old server and web app work with the new database. Versions and pieces that were made stay, and can be deleted in Writ.

## Tests
- `supabase/tests/database/25_finished_pieces.test.sql`: 17, 18, 22 to 34, 45 to 49, and the present calls of the web app.
- `supabase/functions/check-quotes/index.test.ts`: 12.
- `mcp-server/src/finished.test.ts`: 1 to 12, 16 to 21, 24, 30 to 32, 35 to 46, 50 to 52.
- `workflow.test.ts` and `protocol.test.ts`: the guidance of 13 to 15, 43 and 50. They check that the rules are there, not that a model follows them.
- `contract.test.ts`: old calls still work. 53: a search shows that no new tool calls the `ai` function.
- A trial on a temporary database with a signed-in user: confirm a due piece, correct one section and sign it off, a full revision, a second version refused, a split into three posts, a combine of two pieces.

## Results of the trial (25 Dec 2026)
The real server code ran against a temporary Supabase with a signed-in user. It found the due pieces, checked a real and an invented quote on a signed-off piece, confirmed a review, corrected one section with a new source up to the sign-off and the export, started a full revision, made three posts from one piece and one guide from two. Three new versions started at the same moment gave one.

Not tried yet: a real model that follows the two new walkthroughs, and the live project.

## Added while building
- `made_from` and `made_into` cover all versions of a piece, because a link belongs to the version it was made with.
- When a plan is changed, a list of gaps that is left out stays as it was. The answer also shows the instructions that are saved with the plan.
- The content of an internal card is never put in a web search (a rule for the AI app).
- `writ_check_quotes` without ids takes up to 20 quotes of a signed-off piece, and says how many are left.

## Out of scope
- Any UI. For later: show the review note, and the kind of a new version.
- Reminders for pieces that are due, by mail or on a schedule.
- Changing the review interval. Deleting a version or a plan.
- Comparing two versions as a redline. The app can read both and say what differs.
- Updating a page that is published already.

## Plan (one commit each)
1. Naming a piece: codes, versions and companies (1 to 7).
2. The migration and its tests.
3. `writ_get_finished_piece`, and `check-quotes` on a signed-off piece.
4. `writ_confirm_still_accurate` and `writ_revise_piece`.
5. The repurpose plan and creating the pieces.
6. The two workflows, the tool texts, the docs and the map.

## Open questions
None. The user approved the decisions marked "made by Claude" with this spec.
