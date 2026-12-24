# Spec: Beats, a light outline for posts
Status: built
Size: large

> **Changed on 24 Dec 2026** ([outline-redesign](outline-redesign.md)). The benchmark, the outline's conversation setting and the outline's SEO/GEO check were removed, with their settings. So criterion 4 now turns off only section research and the bullet brief, and two messages of criterion 5 are gone: "Beats can't be used with a benchmark." and "Beats can't be used with the outline SEO/GEO check."

## Goal
In a short format, the writer agrees the scope and the order of the post before writing it, without the blog-only steps.

## Users and problem
Writers of LinkedIn posts, Instagram captions, short-form social and promotional social.
Today these formats go from research straight to an empty text. Turning on the existing outline does not help: it adds headings to the export and a web search for each section.

## Terms
- **Beat**: one step in the order of a post. It has a name ("Hook") and a line that says what goes there ("the audit that took 3 weeks").
- **Beats format**: a format whose outline setting is the new value `beats`.

## In scope
- A new outline setting, `beats`, next to `off`, `fixed` and `free`.
- New defaults for the four formats: LinkedIn post, Instagram caption, short-form social, promotional social.
- The Outline step for a beats format, with "Suggest beats".
- The same flow through the Writ connector for Claude.
- A fix for `off` pieces: the section keeps old scope points after the scope is changed.

## Out of scope
- Any change to long formats, case studies, newsletters, carousels, threads and scripts.
- Changing existing formats or started pieces automatically.
- Linking a scope point to one beat. The whole post owes every point.
- A chat about beats. Benchmark, SEO and GEO checks for posts.
- Phone layout.

## Acceptance criteria
These test files are new: `RecipeEditor.test.tsx`, `BeatsStep.test.tsx`, `beats.test.ts`, `repurpose.test.ts`, `17_post_beats.test.sql`.

### Format settings
1. The four formats get these defaults: scope `full`, scope check on, outline `beats`, benchmark off, section research off, bullet brief off, SEO and GEO off. The beats replace the bullet brief, which has the same four parts today.
   Check: `web/src/lib/recipes.test.ts`
2. Each of the four keeps its research sources, brief fields, image prompts and other checks exactly as they are now. A format without web search today stays without it.
   Check: same file, compared with the present values.
3. The other presets do not change. A saved recipe with missing fields is never filled in with `beats`.
   Check: same file. The present `SHORT_FORM` stays as it is, because it fills those gaps and the newsletter, carousel and thread presets are built from it.
4. On the Formats page, the Outline setting has a new choice: "Beats (one section, no headings)". Choosing it turns off the settings that cannot go with it: benchmark, scope suggestions, outline conversation, outline SEO/GEO check, section research and bullet brief. It fills the beat list with Hook, Point, Proof and Close if the list is empty. Nothing is stored until "Save".
   Check: `web/src/components/RecipeEditor.test.tsx`
5. A beats format cannot be saved with one of those settings on, or with no beat names. The messages are:
   - "Beats can't be used with a benchmark."
   - "Beats can't be used with section research."
   - "The beats replace the bullet brief. Turn the brief off."
   - "Beats need at least one name."
   - "A post can have at most 8 beats."
   - "A beat name can have at most 60 characters."
   - "Beats can't be used with the outline SEO/GEO check."

   Check: `web/src/lib/recipes.test.ts`
6. "Start from a base" → "Short-form" gives the new LinkedIn post defaults. Its label is "Short-form (single section, planned in beats)".
   Check: `web/src/components/RecipeEditor.test.tsx`
7. Existing formats and started pieces keep their recipe. The migration updates no row in `formats` and no `recipe` in `pieces`.
   Check: `supabase/tests/database/17_post_beats.test.sql`

### Scope step
8. All four formats have a Scope step with up to 7 points. For a beats format, the AI is told to propose 1 to 3 points. The writer can add more.
   Check: `supabase/functions/ai/prompts.golden.test.ts` (prompt), database test (7 points accepted, 8 refused).

### Outline step
9. When the piece reaches the Outline step, it has one section, headed with the piece's title, and the format's beats with empty lines. The piece stays at the Outline step.
   Check: database test.
10. The page shows the title "Beats" and one row for each beat: drag handle, name, line, remove. "Add beat" adds an empty row at the end. Beats are reordered by dragging only. There are no headings, scope point boxes, content types, "Add section" or "Clear outline".
    Check: `web/src/components/BeatsStep.test.tsx`. A real mouse drag: browser.
11. Edits save by themselves 1.2 seconds after typing stops, with the same lock and the same conflict notice as today's outline. A beat with a name and no line is saved. A row with no name and no line is not saved. A row with a line and no name shows "Give this beat a name." and "Confirm beats" is off.
    Check: same file.
12. A piece has at most 8 beats, a name at most 60 characters and a line at most 300. At 8 beats, "Add beat" is off and says "A post can have at most 8 beats." The boxes stop at their limit. The database enforces the same limits, because the connector does not use the page: "a post can have at most 8 beats", "a beat name can have at most 60 characters", "a beat line can have at most 300 characters". A refused save changes nothing.
    Check: same file, and database test.
13. "Confirm beats" is off until at least one beat has a line. Its reason is "Fill in at least one beat first." Beats that still have no line are removed when the writer confirms.
    Check: same file. The database refuses the same case with "fill in at least one beat first": database test.
14. Confirming gives the section all current scope points and moves the piece to Writing. If it fails, the page stays, the beats stay, and the error shows.
    Check: database test and component test.

### Suggest beats
15. "Suggest beats" sends the brief, scope, approved research, core voice, format profile, learned voice rules and the current beats. It returns 1 to 8 beats. It does not search the web and does not write the post.
    Check: `supabase/functions/ai/writing/beats.test.ts`
16. The result replaces the list and saves like any other edit. A notice says "The beats are updated." with "Undo". Undo puts the earlier beats back.
    Check: `BeatsStep.test.tsx`
17. While it runs, the list cannot be edited, "Suggesting beats…" shows with the usual animation, and a "Stop" button is there. After Stop: "Stopped. Your beats have not changed."
    Check: same file.
18. If it fails or returns nothing usable, the beats do not change. The message is "Couldn't suggest beats. Your beats have not changed. Try again, or fill them in yourself." The existing budget message shows instead when the budget is used up.
    Check: same file.

### Writing step
19. After confirming, Writing shows the present choice of writing by hand or using AI. There is no prepare screen, no web search and no bullet brief.
    Check: `web/src/components/WritingStep.test.tsx`
20. The one section uses the full-width page. The panel behind "Show points and sources" shows the beats under "Beats", as name and line, and the piece's approved research.
    Check: same file.
21. AI drafts, AI edits and the checks receive each beat as its name and line. AI drafts and AI edits follow the beats in order, use the piece's approved research, and write no headings and no beat names. The editor offers no heading buttons.
    Check: `prompts.golden.test.ts` and `web/src/lib/headingRule.test.ts`. That the AI obeys: one real draft per format, read by hand.
22. Beat names and lines are in no export (Markdown, HTML, Word) and not in the sign-off text. The export has the piece title once and no section heading. This stays true after the title is changed in the editor, because the title box changes the piece title and the section heading together, as in an `off` piece.
    Check: `web/src/lib/exportDoc.test.ts`, and a rename test in `web/src/components/WritingStep.test.tsx`
23. Grammar, facts, "Reads well" and scope checks use the piece's approved research and all scope points.
    Check: `prompts.golden.test.ts` (`fact_check_beats`)

### Going back
24. "Reopen outline" opens the beats again. The post text stays. Confirming goes back to Writing with the text still there.
    Check: database test.
25. While the piece is at Writing, the scope can be edited only after the outline is reopened, as today. After a changed scope is confirmed, the section owes the new points once the beats are confirmed again. The beats stay as they were.
    Check: database test.
26. In an `off` piece with one section, a changed and confirmed scope gives the section the new points.
    Check: database test: reopen, change a point, confirm, finish research, read the section.
27. A revision of a signed-off beats piece starts with its beats and its text. If the older piece had no beats, the revision starts with the format's beats and empty lines. If it had several sections, their texts are joined into one.
    Check: database test.

### Claude and repurposing
28. `writ_save_outline` takes `beats` (name and line) for a beats piece. It refuses `sections` there with "This format is planned in beats. Send beats, not sections." It refuses `beats` in any other format with "This format has no beats. Send sections."
    Check: `mcp-server/src/writ.test.ts`
29. `writ_get_piece` and `writ_get_section` return the beats. `one_section` is true. A draft that has a line starting with `#` and a space is refused with "A post has no headings. Remove the # lines." Hashtags such as `#marketing` are accepted.
    Check: same file.
30. `writ_check_piece` says "The beats, open for editing." or "The beats, confirmed." It does not report missing talking points, a missing brief or an unprepared section.
    Check: `web/src/lib/stepViews.test.ts` and `mcp-server/src/step-views-sync.test.ts`, which keeps the two copies the same.
31. A repurposing plan for a beats format proposes no sections and shows no section list.
    Check: `supabase/functions/ai/writing/repurpose.test.ts`

## Edge cases
- The scope is reopened before the beats are confirmed: the beats stay, and confirming takes the new points.
- Two people edit the beats: the present outline lock and banner apply.
- No approved research: "Suggest beats" still works from the brief and scope, and must not invent facts or figures.
- A call to `save_outline` for a beats piece with no section, or with more than one: refused with "a post has exactly one section".
- A call with one section but a missing or wrong id: the database updates the beats of the section that exists. It never replaces that section, because that would delete the post text. Database test: write text, reopen, save without an id, read the text.
- The analysis fixes (`apply_alignment_fixes`) cannot add a section to a beats piece: refused with "this format has no outline sections". Database test.
- Someone else holds the outline lock when a step must change the section: the step is refused with the present lock message, and nothing changes.

## Screens
Outline step, beats format:
- Loading: the present loading state.
- Empty (every beat removed): "No beats yet. Add one, or let AI suggest them." with "Add beat" and "Suggest beats".
- Load error: the present error text. Nothing is editable.
- Save error: "Couldn't save. Your edits are kept here; change something to try again." This is today's text.
- Confirmed: beats as plain text, with "Reopen outline".

## Data stored and why
Beats, in the existing `piece_sections.structure` column: `[{"type":"beat","name":"Hook","note":"…"}]`. They guide the writer and the AI. No new personal data.
The format's beat names use the existing recipe field `outline.template`.

## Encryption needed
As now: HTTPS in transit, host-level at rest. Nothing new to protect.

## Data changes
One new migration, number `20261222000000` or later. No new table or column. It replaces:
- `enter_stage`: creates the beats section (9), and updates the points of an `off` section (26).
- `save_outline`: for a beats piece, updates only the beats of its one section, and checks the limits (12).
- `apply_alignment_fixes`: treats `beats` like `off` when a fix would add a section.
- `confirm_outline`: needs a filled beat, removes empty beats, and sets the scope points (13, 14).
- `revise_piece`: carries the beats (27).

Each starts from its latest version in `supabase/migrations/`. `off`, `fixed` and `free` behave as before, apart from criterion 26.
The stopped side session has an unfinished migration for criterion 26 with the same number. Its idea is reused here. Its worktree is not deleted without the owner's yes.

## Risks
- **A missed place in the code.** About 40 places compare the outline setting with "off". Each must be sorted into "has an Outline step" or "is one section without headings". Two named helper functions replace the comparisons, so a new setting cannot be missed again.
- **Deploy order.** The database goes first. The old app never creates a `beats` recipe, so it is not affected.
- **Rollback.** The old app would show a beats piece as an ordinary outline and could add headings. Before a rollback, set the beats formats back to "Off". Pieces already started stay in the database unharmed, and are best left alone until the new app is back.
- **Longer flow for a small post.** Promotional and short-form social gain two steps. An editor can set a format back to "Off".

## Plan
One branch, `feat/post-beats`. One commit per step.
1. Migration and database tests.
2. Recipe setting, presets, rules, Formats page, and the two helpers in web, connector and edge functions.
3. Scope prompt, "Suggest beats", draft, edit and check prompts.
4. Outline step for beats, and the Writing step changes.
5. Connector and repurposing.
6. Feature docs in `docs/reference/`.

After deploy: an editor switches one format, makes one test post, and checks it from scope to export.

## Open questions
- None.
