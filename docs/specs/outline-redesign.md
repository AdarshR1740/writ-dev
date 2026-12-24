# Spec: Outline step redesign
Status: approved (24 Dec 2026)
Size: large

Replaces most of [analysis-and-outline](analysis-and-outline.md). Design: Figna page `writ-outline`, artboard `writ-outline-combined-claude-20261224` (approved 24 Dec 2026). Use its layout and behaviour only, not its fonts, sample text or tab sizes.

## Goal
The writer agrees where the piece goes, section by section, and can check that the outline still fits the idea. Drafting decides what each section contains.

## Users and problem
Writers of formats with sections (blogs, case studies, scripts, webinars and other fixed or free outlines).
- Today they must finish a benchmark before they see an outline.
- Each section is then a tall card with a content plan, "Point 1" boxes and a depth setting. An outline of 8 sections does not fit on a screen.
- The SEO & GEO check judges the plan as if it were the text, and nothing checks the outline against the idea.

## Terms
- **Direction**: the one line under a heading. It is stored in `piece_sections.purpose`, as today.
- **Content plan**: the blocks in `piece_sections.structure` (answer, table, steps and so on).
- **Search findings**: approved research items with `source_type` = `serp`.
- **Template format**: a format whose outline is `fixed`: case study, webinar outline, video script, short video script, both carousels, X thread, and any format set to "Fixed template". The template is only a set of starting headings.
- **Idea**: the title, topic, keyword, goal and audience of the piece.

## In scope
- One Outline page with one behaviour for every format with sections, `free` or `fixed` (user decision, 24 Dec 2026). The only difference: a template format has no sub-headings.
- An alignment check on the outline, in the app and through Claude.
- Changes to the prompts for the outline, talking points and draft.
- Removal of the benchmark, the content plan editor, the depth setting and the outline's SEO & GEO check.
- The Writ connector, the format settings and the Prompts page, to match.

## Out of scope
- Beats (posts) and formats with no outline: no change to their pages or their drafts.
- The SEO & GEO check on the finished piece: no change.
- The layout of the Writing step.
- Rewriting the outline from the check's result.
- Deleting old columns, functions or saved results from the database.
- Phone layout.

## Acceptance criteria
Test files that do not exist yet: `AlignmentCheck.test.tsx`, `alignment.test.ts` and `outline.test.ts` (edge function), `18_outline_alignment.test.sql`. "Component test" means `web/src/components/OutlineStep.test.tsx`.

### First screen
1. A piece at the Outline step with no sections shows "No outline yet", the line "Start from your scope and research, or write the sections yourself.", and two buttons: "Write my own" and "Create outline". No benchmark shows, before or after.
   Check: `web/src/lib/stepViews.test.ts`, component test.
2. "Write my own" shows one empty section with the cursor in its heading. Nothing is stored until the heading has text. If the writer leaves before that, the first screen shows again.
   Check: component test.
3. A template format opens on its starting headings, because they already exist. While no section has a direction, "Create outline" shows in the outline's header and runs without a confirm box. If the writer clears the outline, the first screen shows, with both buttons.
   Check: component test.

### Create outline
4. While it runs, "Planning the sections…" shows with the usual animation and a "Stop" button. The outline cannot be edited.
   Check: component test.
5. The result is saved as a draft and the notice says "The outline is ready. Edit it as you like, then confirm it." Nothing else runs after it: no content plan and no check.
   Check: `web/src/lib/outlineBuild.test.ts`
6. New sections have no content plan, and their depth is `standard`.
   Check: same file.
7. Stop changes nothing: "Stopped. Your outline was not changed." A failure changes nothing and shows the error, with the button still there to try again.
   Check: `web/src/lib/outlineBuild.stop.test.ts`
8. When an outline has at least one direction, or is not a template format, "Create again" is in the outline's "⋯" menu. It opens a confirm box:
   - Title: "Replace this outline?"
   - Text: "Writ makes a new outline from your scope and research. A section that keeps its heading keeps its text and research."
   - Added when any section has text or its own research: "The others are deleted with their text and research, and Undo can't bring those back."
   - Added when any section has a saved content plan: "Saved content plans are removed. Undo brings them back."
   - Buttons: "Replace the outline" and "Cancel".
   - In a template format nothing is deleted. The title is "Write new directions?", the text is "Writ writes a new direction for each section and links your scope points. Your headings, text and research stay.", and the button is "Write new directions". The line on saved content plans is added in the same case.

   Check: component test.
9. After "Create again", the notice has "Undo". It restores the earlier headings, directions, points and saved content plans, and says "Reverted to your previous outline."
   Check: component test.

10. In a template format, the AI gets the headings the outline has now, or the format's template when the outline is empty. It returns a direction and scope points for each. The server puts them on those headings by position, so the AI can't rename, reorder, add or remove one. A scope point that fits no section stays uncovered and shows in the coverage bar. If the AI returns fewer sections than there are headings, the rest keep what they had.
    Check: `supabase/functions/ai/writing/outline.test.ts`, golden test.
11. In a template format, the writer can still rename, add, move and remove sections by hand.
    Check: component test.

### Rows
12. Each section shows its number, heading, direction and points in words ("Covers", then the point's text). A section with no points shows "No point linked" as plain grey text, with no warning icon or colour. Sub-headings show indented under their section, with no number and no points.
    Check: component test.
13. If the scope has no points, "Covers", "No point linked" and the coverage button do not show.
    Check: component test.
14. A click on a heading or direction opens that row for editing in place. So does Enter on a focused row. One row is open at a time. Escape, or a click outside, closes it and keeps the text. A saved section can never be lost by emptying its heading: while the heading is empty nothing is saved, and closing the row puts the last saved heading back. (Today an emptied heading is left out of the next autosave, which deletes the section with its text and research.)
    Check: component test, `web/src/lib/outlineDraft.test.ts`
15. In an open row, "+ Add a point" lists the scope points that the section does not have yet. "×" on a point removes it from the section only.
    Check: component test.
16. The row menu has "Add sub-heading", "Make it a sub-heading", "Move up", "Move down" and "Remove". On a sub-heading it has "Make it a main heading", "Move up", "Move down" and "Remove". Actions that are not possible are off (for example "Move up" on the first row). A template format has no sub-heading actions.
    Check: component test.
17. Rows can be dragged by their handle. A section moves with its sub-headings. The menu does the same moves with the keyboard.
    Check: `web/src/lib/outlineRows.test.ts` for the order. A real mouse drag: browser.
18. "Remove" asks first when the section has text, its own research, or sub-headings. Title: "Remove "<heading>"?" The text names what goes: "Its text is deleted.", "Its research is deleted.", "Its 2 sub-headings go with it." An empty section is removed at once.
    Check: component test.
19. There is no content plan, no depth setting and no "Plan section contents".
    Check: component test.
20. Autosave, the edit lock, the "someone else" banner and the conflict notice work as they do today. The header shows "8 sections · Saved", "Saving…", or the present "Couldn't save" message.
    Check: the present tests in the same file still pass.
21. "Clear outline" moves into the "⋯" menu, with its present confirm box. "Ask AI" shows for every format with sections. In a template format it keeps the headings unless the writer asks for a change, and never suggests sub-headings.
    Check: component test, golden test.

### Title and keyword
22. At the Outline step, the page header has "Edit title" and a keyword button. Each opens a text box in place. Enter or leaving the box saves; Escape cancels. An empty title is not saved, and the old one returns. The keyword button says "Add a keyword" when there is none. It shows when the format asks for a keyword or the piece has one.
    Check: component test for the header.
23. Both take the outline lock before saving. If someone else has it: "Someone else is editing the outline. Take over from the banner to save your changes." After the outline is confirmed, neither can be edited.
    Check: same test.

### Coverage and confirm
24. The bar at the bottom stays on screen. It shows "5 of 6 points covered", or "All 6 points covered", and "Confirm outline". The count includes only sections that have a heading.
    Check: component test. Staying on screen: browser.
25. The coverage button opens "Points from your scope": each point with its sections ("Sections 1, 2"). A missing point has "Add to a section", which lists the main headings. Choosing one links the point.
    Check: component test.
26. "Confirm outline" works with missing points and with alignment problems. It is off only when there are no sections or while something is saving. If it fails, the page stays and shows the error.
    Check: component test.
27. A confirmed outline is read-only. "Reopen outline" shows as today. The last alignment result can be read, with no button to run it.
    Check: component test.

### Alignment check
28. Before the first run, a strip above the outline says "Does the outline match your idea and answer the core question?" with "Check alignment". It runs only when the writer presses it. It is off while an edit is not saved, and when there are no sections. The server refuses it once the outline is confirmed: "The outline is confirmed. Reopen it to check it again." It takes the outline lock before it spends anything on the AI.
    Check: `AlignmentCheck.test.tsx`, `alignment.test.ts`
29. The check reads the idea, core question, scope points and outline (headings, directions, levels and linked points). It does not read the research, search the web, or judge SEO, wording, layout or length.
    Check: `alignment.test.ts`, `supabase/functions/ai/prompts.golden.test.ts`
30. The heading is one of:
    - "Matches your idea."
    - "Mostly matches your idea. 1 thing to look at." or "… 2 things to look at."
    - "Pulls away from your idea. 3 things to look at."

    The server makes the verdict agree with the list: no problems and an answered (or skipped) core question is always "matches"; otherwise it is never "matches".
    Check: `alignment.test.ts` for the rule, `AlignmentCheck.test.tsx` for the words.
31. The first line is the core question: "Answers the core question.", "Partly answers the core question." or "Does not answer the core question.", then one sentence that names the sections. "Partly" and "does not" count as one thing to look at.
    Check: `AlignmentCheck.test.tsx`
32. Each problem has a short title that names its section, one sentence that explains it, and "Go to section 6", which scrolls to that row and opens it. There are at most 6 problems. A problem about a section number that does not exist is dropped.
    Check: both files.
33. A scope point that no section covers is not a problem in the check. The coverage bar already shows it.
    Check: `alignment.test.ts`
34. The check works when the piece has no keyword, goal, audience, core question or points. What is missing is left out of the prompt and named at the end: "Checked against the idea, core question and points. This piece has no goal, so that was skipped." With no core question, the core question line does not show. A missing audience or keyword is not named.
    Check: both files.
35. After a change to anything the check read, the strip says "Out of date. The outline changed after this check." when the outline changed, or "Out of date. The scope or brief changed after this check." The button is "Check again". The old result can still be opened.
    Check: `AlignmentCheck.test.tsx`, `18_outline_alignment.test.sql`
36. A change made while the check runs makes its result out of date at once. The text that was checked is identified before the AI starts.
    Check: `alignment.test.ts`
37. While it runs: "Checking the outline against your idea…" with "Stop". Stop: "Stopped. The last result was not changed." A failure shows the error and keeps the last result.
    Check: `AlignmentCheck.test.tsx`
38. The check never changes the outline and offers no rewrite.
    Check: `alignment.test.ts` (it writes only its own column).
39. Section numbers in a saved result follow the sections. The result stores section ids. If a section is gone, its button does not show.
    Check: `AlignmentCheck.test.tsx`

### Prompts for the outline
40. "Create outline" gets the brief, scope, approved research, format profile and voice as today. It and "Ask AI" no longer get the benchmark's result, also when an old piece has one. Search findings are taken out of `<approved_research>` and given as `<search_background>`, with this rule: background on what others cover and what people ask; never a list of sections to copy, and never a rule to follow.
    Check: golden test. (Today they are mixed into the approved research with a `serp` label.)
41. The prompts for "Create outline" and "Ask AI" ask for a direction that says what the section does for the reader. They forbid layout ("a table", "numbered steps"), length, "open with the answer", and finished wording. They no longer mention the benchmark or depth.
    Check: golden test.
42. Both prompts keep these rules: every scope point served, specific headings, usually 4 to 8 sections, sub-headings only for parallel items, the company's rules come first.
    Check: golden test.

### Prompts for writing
43. When a section has no content plan, the draft prompt tells the AI to choose the form that suits the content: a comparison as a table, a procedure as numbered steps, parallel points as a list, and prose for argument and explanation. It must not add a form only for variety. Slides, thread posts and scripts keep the form of their format: no tables or lists that the format does not use. This is a note added by Writ after the prompt, so a company that has changed its draft prompt gets it too. It replaces the rule "Without a planned structure, write prose". It is added only when the section has no plan, and never for the opening of a section with sub-headings.
    Check: golden test, `supabase/functions/ai/writing/section.test.ts`
44. When a section has a saved content plan, talking points and draft use it exactly as today, and the Writing step still shows it.
    Check: the present golden test for a planned section does not change.
45. When a section has no plan, the talking points are not grouped by part, and the AI is not asked to suggest extra parts.
    Check: golden test.
46. The prompts for beats, for one-section formats, and for the opening of a section with sub-headings do not change.
    Check: their golden files do not change.
47. Before release, sections 5 and 8 of SI-0011 are drafted both ways, with the same model and research: the old prompt with content plans, and the new prompt with no plans. The user reads both without being told which is which. The new prompt ships only if the user prefers it or finds it equal. If not, it is changed and compared again.
    Check: by the user. The choice is written in the decision file.

### Claude connector
48. These tools are removed: `writ_save_analysis`, `writ_mark_findings`, `writ_apply_alignment_fixes`, `writ_save_outline_checks`. A new tool, `writ_save_alignment_check`, saves the result in the same shape as the app and takes the outline lock.
    Check: `mcp-server/src/writ.test.ts`, `mcp-server/src/contract.test.ts`
49. `writ_get_check_input` with scope `outline` returns the input of the alignment check. Scope `analysis` is removed. The save is refused if anything the check read has changed since: "The outline, scope or brief changed after you read it. Read it again with writ_get_check_input, then check again."
    Check: `mcp-server/src/writ.test.ts`
50. `writ_add_expert_answer` stays, described as adding the writer's own knowledge to the piece's research. `depth` in `writ_save_outline` and `gap` in `writ_add_research` are still accepted, so old saved prompts do not fail. `depth` is ignored. `gap` is refused with: "Gap searches were removed. Add research at the Research step, or to a section."
    Check: same file.
51. The `new_piece` prompt has no gap analysis step and no SEO & GEO check of the outline. After the outline is saved, Claude offers the alignment check once and does not insist. Its outline and drafting rules match criteria 41 and 43.
    Check: `mcp-server/src/protocol.test.ts` (it names only tools that exist), and a read of the prompt.
52. `writ_check_piece` no longer mentions the benchmark. An outline that was never checked is not reported as a problem.
    Check: `web/src/lib/stepViews.test.ts`, `mcp-server/src/step-views-sync.test.ts`
53. The removal is recorded in `mcp-server/COMPATIBILITY.md` as a deliberate break, with version 0.3.0. The contract test lists the four removed tools and the removed `analysis` value of `writ_get_check_input`, so any other removal still fails.
    Check: `mcp-server/src/contract.test.ts`

### Settings
54. The Formats page no longer has the "Analysis" group, "SEO/GEO check on the outline", or "AI suggestions in a conversation" for the outline (every format with sections has it now). No setting replaces them. The scope's own conversation setting stays.
    Check: `web/src/components/RecipeEditor.test.tsx`
55. Saved formats and pieces that still hold these settings open and save without an error. The app ignores the old values. No row in `formats` or `pieces` is changed by the migration.
    Check: `web/src/lib/recipes.test.ts`, and a read of the migration.
56. The Prompts page no longer lists the prompts for the benchmark, its fixes, its re-check, "Improve section structure" and "Checks for an outline". It lists "Check the outline against the idea". A company's saved versions of removed prompts stay in the database, unused.
    Check: `supabase/functions/ai/index.test.ts`

## Edge cases
- **A tab that was open during the release.** It may still ask for a removed AI step. The answer is "This step was removed. Reload the page." Nothing is changed.
- **A piece in the middle of a benchmark.** It opens on the first screen, or on its outline if it has one. The old result stays in the database and is not shown.
- **Research that a gap search found and nobody reviewed.** It stays unreviewed and unused. It does not block confirming.
- **A saved plan on a section whose heading or direction has changed.** The draft still follows the plan (user decision). The Writing step shows it.
- **A section with no direction.** The row says "Add a line of direction". It can be confirmed.
- **Two sections with the same heading.** Each is matched once, as today.
- **Very long outline** (12 sections, 40 rows). The page scrolls; the bottom bar does not cover the last row.
- **Someone takes over while the check runs.** The result is not saved, and is shown so that the writer can read it, as with other checks.

## Screens
**Outline page, no sections**: criterion 1. Loading: the usual loader. Error: the error text; nothing typed is lost.

**Outline page, with sections**, top to bottom: alignment strip, outline (header, rows, "+ Add section"), coverage list when open, bottom bar. It is centred, at most 1080 px wide, and adapts to the card's width by itself.

State checks: it saves, it reopens, it clears, and the counts match the rows.

## Data stored and why
- `pieces.outline_alignment` (new, jsonb): the last check, so that it is there after a reload and in Claude. It holds the time, verdict, core question result, problems (section id, title, text), what was skipped, and a fingerprint of what was read.
- No new personal data.

## Encryption needed
In transit: HTTPS. At rest: as for the rest of the piece. The result is a judgement on the company's own outline, with the same sensitivity.

## Data changes
One new migration, `20261225000000_outline_alignment.sql`:
- Adds `pieces.outline_alignment`.
- Adds a function, `outline_basis(target_piece)`, that returns two fingerprints: one of the outline, one of the scope and brief. The app, the AI function and the connector all use it, so they always agree on "out of date". It answers only a member of the piece's company, or the server's own role, which it checks for by name. Execute is revoked from `public` and `anon`. The database test calls it as a member, as a member of another company, and signed out.
- Recreates `guard_piece_locks` with the new column, so the outline lock protects it. `track_piece_versions` does not change: a check is not an edit, and counting it as one would make Claude's next save of the outline be refused.

Kept and unused, to be dropped in a later release: `pieces.analysis`, `pieces.seo_geo_outline`, `apply_alignment_fixes`, `undo_alignment_fixes`, and the removed settings in `default_recipe()`. That function gives new pieces with no format their workflow. The old server functions refuse a step whose setting is missing, so removing the settings now would break those pieces after a rollback (user decision, 24 Dec 2026). Until then, the test that compares `default_recipe()` with the app's default leaves these settings out. `piece_sections.structure` and `depth` stay.

## Risks
- **Drafts become flat again** (decision 23). Criterion 47 must pass before release. To undo: restore the previous draft note; no data is involved.
- **The comparison needs the new AI functions, which are live only after a deploy.** It runs on the local stack, with a copy of SI-0011. The user adds their own provider key there. If the local stack cannot run it, stop and ask the user.
- **The outline cannot ship without the new draft prompt**, because new sections have no plan. They are in one release.
- **Connector users see tools disappear.** The rule in `COMPATIBILITY.md` is to keep a retired tool for one release. The user decided to remove them at once (24 Dec 2026). Writ has one user today. They reconnect the connector after the release.
- **The check is wrong or too strict.** It only advises, and never blocks.
- **Rollback**: the web app and connector can go back one release. The migration only adds, so the old version still works with it.

## Plan
One commit per step, on `feat/ui-redesign`.
1. `feat`: migration and its database test.
2. `feat`: the alignment check in the AI function, with tests.
3. `feat`: outline prompts (search background, direction only, template headings kept).
4. `feat`: talking points and draft prompts for sections with no plan.
5. The comparison in criterion 47. Stop for the user's choice.
6. `feat`: the new Outline page: rows, menu, drag, coverage bar, first screen.
7. `feat`: title and keyword in the page header.
8. `feat`: the alignment strip on the page.
9. `refactor`: remove the benchmark, content plan editor, outline SEO & GEO check, their settings and prompts.
10. `feat`: the connector: tools, prompt, health check, docs, version.
11. `docs`: `analysis-and-outline.md`, `post-beats.md` (its messages about removed settings), `mcp-server.md`, `docs/reference/features.md` and `docs/decisions/ui-redesign.md`.

After steps 1, 2 and 10: `secure-reviewer`. After every step: `test-runner`. Before the round ends: the browser tests, and a look at the page at the user's own screen width.

## Open questions
- None.
