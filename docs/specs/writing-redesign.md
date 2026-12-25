# Spec: Writing step redesign
Status: built (25 Dec 2026)
Size: large

Changes parts of [section-writing](section-writing.md), [scope-and-single-section](scope-and-single-section.md) and [readable-drafts](readable-drafts.md). Design: Figna page `writ-writing`, artboards `writ-writing-combined-claude-20261224` and `writ-writing-combined-points-claude-20261224` (approved 24 Dec 2026). Use their layout and behaviour only, not their fonts, sample text or tab sizes.

## Goal
The writer sees the text high on the page, with the points beside it, and can find and settle each flag from the checks without searching for it.

## Users and problem
Writers of every format.
- The text starts at about 600 px, below a progress bar, a notice and a section card.
- The points and sources are below the text, so the writer scrolls between them.
- A flag quotes a sentence, and the writer must search for it. A fact flag can't be ignored, and an ignored "Reads well" flag comes back after a reload.
- Four checks need four clicks, one after another.

## Terms
- **List**: the section list at the left. **Strip**: the list when it is folded.
- **Panel**: "Points and sources".
- **Flag**: one result to look at. A grammar suggestion, a fact flag, a "Reads well" passage, or a scope point that is "partly" or "missing".
- **Open flag**: a flag that is not ignored or accepted.
- **Out of date**: the text changed after the check ran.
- **Next unwritten section**: the first one after this section that is not marked written. If there is none, the first one from the top.

## In scope
- The layout of the Writing step, for pieces with many sections and with one.
- "Run all", marks in the text, "Show in text", and "Ignore" for facts.
- Ignored flags are remembered until the check runs again.
- Going to the next unwritten section after "Mark section written".
- Saving the text before the page goes to another section.

## Out of scope
- AI prompts, the server functions and the Claude connector: no change.
- The research and brief screens of a section that is done by hand: only the header above them changes.
- The progress screens of "Prepare" and "Write using AI".
- What "Read the full draft" and "All points" show, except the section numbers.
- Keeping grammar suggestions after the writer leaves the section. Only their count is stored, as today.
- Leaving by a sidebar link, or closing the browser tab, within 900 ms of the last key. Those last letters can be lost, as today.
- Phone layout.

## Acceptance criteria
"Component test" means `web/src/components/WritingStep.test.tsx`. "Checks test" means `web/src/components/writing/SectionChecks.test.tsx`. New files: `web/src/lib/flagMarks.test.ts`, `web/src/lib/checkFlags.test.ts`, `web/e2e/writing.e2e.ts`.

### The list
1. The list's header shows "Sections" and "3 of 8 written", with a thin progress line. The separate bar at the top of the page is gone.
   Check: component test.
2. Main headings are numbered 1, 2, 3. Sub-headings are indented and have no number, as in the outline. The headings wrap and are never cut. "All points" uses the same numbers.
   Check: component test. (Today a sub-heading uses up a number.)
3. Each row has one mark, with the same words for screen readers:
   - tick: "Written"
   - "!": "2 to look at" (also shown as text under the heading)
   - ring with a dot: "Ready to write", or "Started" when it has text
   - empty ring: "Not prepared", or "Research" or "Brief" when it is done by hand

   A written section always has the tick, whatever its checks say.
   Check: component test.
4. The number to look at counts open flags for facts, "Reads well" and scope. Grammar suggestions count only for the section that is open, because they are not stored.
   Check: `checkFlags.test.ts`
5. The list's footer shows only the lines that apply:
   - "2 not prepared" with "Prepare them". It opens the first of them, and starts nothing.
   - "3 without text" with "Write them using AI". It shows when every section is prepared, at least one has an AI draft, and the format allows AI drafts. It starts the run, as today.
   - "Read the full draft", when a section has text, and "All points", when a section has points.

   Check: component test.
6. "‹" folds the list to a strip with the same marks, and "›" unfolds it. Each mark opens its section, and its tooltip is the heading. The choice is remembered for each piece in this browser.
   Check: component test.
7. While "Prepare" or "Write using AI" runs, the list's sections and links are off, as today.
   Check: component test.

### The editor
8. The editor's header has "‹" and "›" (previous and next section), "Section 3", "2 to look at ↓", "Revise", "Points and sources" and "⋯". For a sub-heading the text is "Sub-heading in section 3". The arrows are off at the first and last section.
   Check: component test.
9. "2 to look at ↓" opens the Checks card if it is folded, and scrolls to it. It does not show at zero, or on a written section.
   Check: component test.
10. The heading is edited in place, as today, and wraps when it is long. Enter saves it and never adds a line. The direction shows below it, then "Covers 2 points", which opens the list of scope points in place. A section with no direction or no points does not show that line.
    Check: component test. Wrapping: browser.
11. The section card above the editor is gone.
    Check: component test.
12. The "⋯" menu has "Copy this section", "Copy entire draft", "Clear text…" and "Delete section…".
    - After a copy, the item says "Copied" for a moment. If the browser refuses, the window "Copy this text" opens, as today.
    - "Clear text…" and "Delete section…" keep their present confirm windows, reasons and effects.
    - "Clear text…" does not show on a written section. "Delete section…" does not show for a piece's only section, or when the piece is finished.
    - A section that is still at research or brief has only "Delete section…".

    Check: component test.
13. The toolbar stays at the top of the window and the bottom bar at the bottom while the text scrolls. The line being typed is never behind either of them.
    Check: `writing.e2e.ts`
14. The bottom bar shows "312 words", "Started from an AI draft" when that is so, and "Mark section written". A written section shows "Written" and "Reopen". There is no "Next section" and no "Save draft" button. The save state ("saved", "saving…", "unsaved") shows in the toolbar. On a written section it does not show, because nothing can change.
    Check: component test.
15. The lock banner, the "changed while you were editing" notice and the "two titles" notice show between the header and the heading, and work as today.
    Check: the present tests in the same file still pass.

### Moving between sections
16. Before the page opens another section, the full draft or "All points", unsaved text is saved. This applies to the list, strip, arrows, footer and "Mark section written". Only one save runs at a time: a save waits for an autosave that is under way, and text on the server that is the same as the text on screen counts as saved, not as a conflict. (Today, a click in the list within 900 ms of the last key can lose that typing.)
    If the text can't be saved (an error, a conflict, or someone else holds the section), a window opens: "Your latest edits are not saved.", with the reason, "Stay here" and "Leave without saving". "Stay here" keeps the text. "Mark section written" shows the error instead, and stays.
    Check: component test.
17. A step tab does the same before it changes the step. The section's lock is let go only after that save has ended.
    Check: component test.
18. "Mark section written" saves, completes the section, then opens the next unwritten section at its top, and moves the keyboard focus to its header. After the last one, the page stays on that section.
    Check: component test.
19. If saving or completing fails, the page stays on the section and shows the error, as today.
    Check: component test.
20. When every section is written, a bar above the list and the editor says "Writing is complete. You can still reopen a section to edit it." with "Send to sign-off →". A format with image prompts says "Send to image prompts →". Before that, there is no bar and no such button. The Sign-off tab still opens, and shows what is missing.
    Check: component test. The tab: the present behaviour of `PiecePage.tsx`, unchanged.
21. "Reopen" keeps the writer on that section and takes the bar away.
    Check: component test.

### Points and sources
22. The panel opens beside the text. While it is open there, the list is folded. When it closes, the list goes back to what the writer chose before. "›" on the strip closes the panel and unfolds the list.
    Check: component test. Layout: browser.
23. Until the writer chooses, the panel is open for a section with no AI draft, and closed for one that started from an AI draft. The choice is remembered for each piece in this browser, as today. Unfolding the list in criterion 22 counts as choosing "closed".
    Check: component test.
24. The panel has two tabs, "Points 4" and "Research 6", and "×". It opens on "Points", or on "Research" when there are no points, brief, beats, plan or scope points to show.
    Check: component test.
25. The "Points" tab shows what the panel shows today: heading ideas, talking points with their evidence, parts to consider, "Where you'll need your own view", the brief, the beats, and the planned structure. At its end is "Covers from your scope", with the scope points. While the panel is open, "Covers 2 points" does not show under the heading.
    Check: component test.
26. A source number such as "[1]", in the panel or in a fact flag, opens the panel on "Research" and scrolls to that source.
    Check: component test. Scrolling: browser.
27. "Points and sources" does not show when there is nothing to show in it.
    Check: component test.
28. When the page is too narrow for the text and the panel side by side (content under 820 px), the panel goes below the text and the list does not fold for it. Under 640 px, the list goes above the text. This follows the width of the content, not of the window.
    Check: `writing.e2e.ts`

### The Checks card
29. The card shows "Checks", "Advice only", "Run all" and a button to fold it. It is open when a section opens. It shows only the checks that the format has on, and does not show when all are off or on a written section.
    Check: checks test.
30. Each check is one label. The words are:

    | State | Label |
    |---|---|
    | Never run | "Facts · not run" |
    | Current, no open flags | "✓ Facts" |
    | Current, open flags | "! Facts · 1" |
    | Out of date, no open flags | "Facts · out of date" |
    | Out of date, open flags | "! Facts · 1 · out of date" |
    | Running | "Facts · running…" |
    | Failed | "Facts · failed" |
    | Scope, no points linked to the section | "Scope · no points" |

    A tick never shows when the text changed after the check.
    Check: checks test.
31. A click on a label opens its details below. One is open at a time. At first, the first check with open flags is open. With none, all are closed.
    Check: checks test.
32. The details have the flags and "Run", "Run again" or, after a failure, the error and "Try again". An out-of-date check says "Edited since the last check. Check again." A check that found nothing says "No corrections.", "Every claim matches.", "Nothing to look at." or "Every point is covered."
    Check: checks test.
33. When the grammar check found something but its suggestions are gone (after a reload, or after leaving the section), its label is "Grammar · run again", whether or not the text changed since. Its details say "The 3 suggestions are not kept after you leave the section. Run it again to see them."
    Check: checks test.

### Run all
34. "Run all" runs, one after another, each check that has not run, is out of date, failed, or is in the state of criterion 33. It leaves out "Scope" when the section has no points. It never runs a check that is current.
    Check: checks test.
35. It is off with a tooltip: "Write something first", "All checks are up to date", or "Someone else is editing this section". It does not show when the format has only one check on.
    Check: checks test.
36. Unsaved text is saved before each check starts. If that save fails, the run ends and the error shows.
    Check: checks test.
37. While it runs, it says "Running 2 of 4…" with "Stop". The writer can go on typing. A result for older text shows as out of date.
    Check: checks test.
38. If one check fails, its label says "failed" and the others still run. When the monthly budget is used up, or someone else takes the section, the run ends, and the error shows once.
    Check: checks test.
39. "Stop" starts no more checks and keeps the results that are in: "Stopped. Finished checks are kept. If the check that was running had already finished, its result shows after a reload."
    Check: checks test.
40. Leaving the section ends the run in the same way, without a message. Single runs have the same "Stop" and text.
    Check: checks test.

### Flags
41. A grammar suggestion has "Accept", "Show in text" and "Ignore". A fact flag has "Show in text" and "Ignore". A "Reads well" passage has "Accept" (only with a replacement), "Show in text" and "Ignore". A scope result has no buttons.
    Check: checks test.
42. "Ignore" on a fact or "Reads well" flag hides it and lowers the count. It is saved, so it stays hidden after a reload, in another browser, and for other people. It ends when the check runs again. The check's own result is not changed in any other way.
    Check: checks test, `20_ignored_flags.test.sql`
43. When flags are ignored, the details say "1 ignored" with "Show again", which brings back all ignored flags of that check.
    Check: checks test.
44. "Ignore" and "Show again" take the section's lock, then read the saved result again and change only the flags in question, so ignores saved by someone else stay. If the save fails, the flag is as it was before the click, and the error shows. If the check ran again in the meantime, nothing is overwritten: "This check ran again. Here are the new results."
    Check: checks test, `checkFlags.test.ts`
45. Ignoring does not count as an edit: the text's version stays the same, and no check goes out of date.
    Check: `20_ignored_flags.test.sql`
46. A fact flag whose sentence is no longer in the text stays in the list and in the count, with "You changed this sentence. Run Facts again." If the check is current and the sentence still can't be found, it says "This sentence could not be found in the text." In both cases "Show in text" is off and "Ignore" works.
    Check: checks test.
47. A "Reads well" passage or grammar suggestion that is no longer in the text is not shown or counted. A "Reads well" passage that is in the text more than once is not shown either, as today, because "Accept" could change the wrong one. When "Accept" is undone, the flag is open again, and a Redo settles it again. The details show a quote without Markdown signs, unless a suggestion changes only those.
    Check: `checkFlags.test.ts`

### Marks in the text
48. While a section is not marked written, every flag that counts is marked in the text at the same time. A written section has no marks. Each kind has its own underline, so the difference is not only colour: wavy for grammar, solid for facts, dotted for "Reads well". The tooltip gives the check and the issue. Scope results are not marked.
    Check: `flagMarks.test.ts`. The look: browser.
49. A mark goes away when its flag is ignored or accepted, or when its words change. It moves with the text around it.
    Check: `flagMarks.test.ts`
50. One matcher finds passages for the marks, the counts, the messages in criterion 46 and "Accept". It compares the words as they show, without Markdown signs, so a passage is still found after the editor writes the same text in its own Markdown form. It finds a passage that is partly formatted or a link, that is in a list, quote or table, or that covers more than one paragraph. A grammar or fact passage that is in the text more than once is marked at the first place, which is also where "Accept" changes it. "Accept" keeps the text around the passage as it was, and one Undo brings the passage back.
    Check: `flagMarks.test.ts`
51. "Show in text" scrolls the passage to the middle of the window and makes its mark stronger, until the next "Show in text" or edit. It does not change the text or the selection.
    Check: `flagMarks.test.ts` for the state, `writing.e2e.ts` for the scroll.
52. Marks are never saved, copied or exported, and showing them is not an edit: nothing is saved, no lock is taken, and the checks stay current. Find and replace works as before, also on marked words.
    Check: `flagMarks.test.ts`, `web/src/components/RichEditor.test.tsx`

### Cards below the checks
53. "Sources linked in this section" and its number is a closed card. When a link is not in the section's research, the closed card also says "1 not in the research", so the warning is not hidden. Its content does not change. It does not show with no links.
    Check: `web/src/components/Links.test.tsx`
54. "Write like a leader" is a closed card with the present content. It does not show on a written section.
    Check: component test.
55. A written section whose scope check ran has a closed card "Scope results", with the results that show there today.
    Check: component test.

### Other states
56. A section that is not prepared shows, in the editor's place: "This section is not prepared", "Writ searches the web and writes talking points for it.", "Do it by hand" and "Prepare 2 sections" (or "Prepare 1 section"). The number leaves out sections that the writer does by hand. After a failure, the error and "Try again" show, as today.
    Check: component test.
57. A section done by hand keeps "You're working through this section by hand." with "Back to preparing with AI".
    Check: component test.
58. When every section is prepared and none has text: "Ready to write", "8 sections have talking points and sources.", "Write using AI" and "Write it myself". One section: "This section has talking points and sources." A post with beats: "Your beats and sources are ready." When the format does not use AI drafts, "Write using AI" does not show.
    Check: component test, `web/src/components/SectionPrep.test.tsx`
59. A piece with one section has no list, strip, arrows or section number. The text lines stop at 720 px. The panel opens beside the text. The button says "Mark as written". After it, the bar in criterion 20 shows.
    Check: component test. Width: browser.
60. The page has no serious accessibility problems with the panel open, the panel closed, and flags marked. The list, strip, menu, tabs and labels all work with the keyboard.
    Check: `writing.e2e.ts`

## Edge cases
- **No text.** Checks are off with "Write something first". Copy this section is off with the same words.
- **Someone else holds the section.** The text is read-only, as today. Flags and marks show. "Accept", "Ignore", "Show again" and the runs are off.
- **Someone takes over during a check.** The result is not saved and the message shows, as today.
- **Claude runs a check while the section is open.** The new result shows after a reload, as today. "Ignore" on the old one gives the message in criterion 44.
- **Two flags on the same words.** Both marks show, and each flag has its own buttons.
- **A long list** (40 rows). The list scrolls by itself, and the open section is in view.
- **A saved result from before this release.** It has no ignored flags. It opens and counts as before.
- **The browser can't store choices.** The defaults apply, with no error.

## Screens
**Writing step**, top to bottom: the "complete" bar when it applies, then the list, the editor and the panel side by side. Below the editor: Checks, Sources, Write like a leader. At most 1080 px wide, as every page.
- Loading: the usual loader.
- Empty: "This piece has no sections. Reopen the outline and add some.", as today.
- Error: the error text. Typed text stays.
- State checks: it saves, it reopens, it clears, and the counts match the flags.

## Data stored and why
- `ignored: true` on a flag, inside the saved `fact_check` and `prose_check` of the section. Reason: the writer settles a flag once. It has no name or time. The audit file from Sign-off already holds the fact check, so it now also shows which flags were ignored.
- In the browser only: list folded, panel open, for each piece.

## Encryption needed
In transit: HTTPS. At rest: as for the rest of the section. No new kind of data.

## Data changes
No migration. The app updates the two existing columns, under the present lock and access rules. Before the update, the app takes the lock and reads the result again. The update applies only if the check's `checked_at` is still the one it read. A new database test, `20_ignored_flags.test.sql`, proves the lock, the access of another company, and that `content_rev` stays the same.

"Ignore" counts as a change to the section, like a check does. So if Claude read the section before it, Claude's next save is refused until it reads it again.

## Risks
- **Marks slow down typing in a long text.** The search runs again only after an edit, on at most about 30 passages. Checked with a 3,000-word section in the browser.
- **A mark counts as an edit by mistake.** The section would then lock and save by itself. Criterion 52 guards this.
- **The writer ignores a real error in a fact.** The count goes down, but "1 ignored" stays visible, and the audit file shows it.
- **Rollback**: the web app can go back one release. The old version does not know `ignored`, so ignored flags show again. Nothing is lost.

## Plan
One commit per step, on `feat/ui-redesign`.
1. `fix`: save the text before leaving a section (criteria 16, 17).
2. `feat`: the page's layout: list, strip, editor header, menu, bottom bar, complete bar, next section (1 to 15, 18 to 21, 59).
3. `feat`: the points panel beside the text (22 to 28).
4. `feat`: the Checks card and "Run all" (29 to 40), and the cards below it (53 to 55).
5. `feat`: "Ignore" that is remembered, with its database test (41 to 47).
6. `feat`: marks and "Show in text" (48 to 52).
7. `feat`: the "not prepared" and "Ready to write" cards (56 to 58).
8. `test`: `writing.e2e.ts` and the accessibility check (13, 28, 51, 60).
9. `docs`: the three older specs, the index in `docs/specs/README.md`, `docs/reference/features.md` and `docs/decisions/ui-redesign.md`.

After every step: `test-runner` and `diff-reviewer`. After step 5: `secure-reviewer`. Before the round ends: a look at the page at the user's own screen width.

## Open questions
- None.
