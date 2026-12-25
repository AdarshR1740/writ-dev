# UI redesign: Research, Scope, Outline and Writing steps, sidebar, tabs and page position

Decided 23 Dec 2026. The design is the Figna page "01 · Research Step", artboard "Fixed". Live since pull requests 67, 68 and 69.

UI development is paused since 25 Dec 2026. See [mcp-and-backend-first](mcp-and-backend-first.md).

## Research step
- One source is open at a time. The others are small cards without buttons, and open with a click.
- After a source is approved or rejected, the next one to review opens by itself. After the last one, it goes back to any that were skipped. This removes the extra click that cards without buttons would need.
- The line that listed the review keys is gone (user decision). The keys still work.
- "Do automated research" / "Search again" stays in the review bar, although the design does not show it.
- After research is finished, the cards use the full width, because there is no side column. They start closed and open with a click, to read only.
- "Your insights" is open by default and shows three. Each insight keeps its "Add" button, which the design does not show. "+ Add insight" opens the Insights page.

## Scope step
- The design is the Figna page "07 · Scope Step", except for the labels. "Core question" and "Key points to include" sit beside their text, not above it (24 Dec 2026). With the labels above, a short scope left more than half of the card empty on a wide screen.
- The label moves above the text by itself when the card is too narrow for both. There is no screen size to set (user decision).

## Outline step
Decided 24 Dec 2026. The design is the Figna page "08 · Outline Step", artboard "Combined". Spec: [outline-redesign](../specs/outline-redesign.md).

- The outline says where the piece goes. What each section contains is decided when it is written. So the content plan, the depth setting and "Plan section contents" are gone, and a section is one line of direction.
- The benchmark and the outline's SEO & GEO check are gone (user decision). One check replaces them: does the outline still match the idea, and does it answer the core question? It only advises, and runs only when the writer asks.
- One page for every format with sections. The only difference: a format with a fixed template has no sub-headings, and "Create outline" never changes its headings (user decision). "Ask AI" changes one only when the writer asks.
- A section that already has a content plan keeps it, and the draft still follows it. "Create again" removes the plans, says so first, and Undo brings them back.
- **No comparison of drafts before release** (user decision). The plan was to draft two sections with the old and the new prompt and compare them blind. So nobody has read a draft that a real model made from the new prompt. Read the first real drafts with that in mind: decision 23 was made because drafts were flat. To undo, put back the previous draft note. No data is involved.
- Closed rows show each scope point on one line and cut it when it is long, because real points are full sentences. An open row shows them whole. This was Claude's choice, and the user has not commented on it.
- The tools for the removed steps left the Claude connector at once, not one release later (user decision, because Writ has one user). After the release, disconnect the connector and connect it again.
- The database keeps the old columns, functions and default settings for one more release, so that a rollback works. Formats made or saved in the new version do not have the old settings. After a rollback, the old server would refuse the benchmark and the outline's conversation for pieces started from them.
- The prompt for a section's bullet brief no longer gets the old benchmark's findings. One word in it changed ("analysis" is now "research"), also for one-section formats.
- "Loading the last check…" shows until the database has said whether the result is current. Without it, an old result looked current for a moment.

## Writing step
Decided 24 Dec 2026, built 25 Dec 2026. The design is the Figna page "writ-writing", artboards "combined" and "combined-points". Spec: [writing-redesign](../specs/writing-redesign.md).

- The text starts high on the page. The progress bar, the notice and the section card above it are gone. Their content is in the list, in the "⋯" menu and under the heading.
- The points are beside the text, not under it. The panel needs the room of the list, so the list folds to a strip while the panel is open there. What fits depends on the width of the content, not of the window, because the sidebar can fold.
- The step tabs do not stay at the top of the window on this step, as they do on the others. The editor's toolbar has that place. Before this, the tabs covered half of the toolbar.
- The section that is not prepared keeps the header with the arrows and its heading. The design shows only the card. Without the header, the writer does not see which section it is.
- "Ignore" is saved inside the result of the check. It has no name or time. It ends when the check runs again, because then the flags are others.
- One matcher finds a quoted passage for the count, the mark and "Accept" (`web/src/lib/passages.ts`). It compares the words as they show. The editor writes the same text in another Markdown form than the AI saw, so a comparison letter by letter missed passages.
- "Accept" changes only the letters that differ, as one step to undo. A replacement that does not fit the cells of a table is refused with a message, and the flag stays.
- Each kind of mark uses another CSS property (text underline, shadow, border), because the editor puts two marks on the same words on one element.
- The text before a check is saved once. It does not wait until the writer stops typing: the result of an older text shows as out of date.
- "See all the prepared material first" is gone from the "Ready to write" card. "All points" in the list shows the same.

## Every page
- The sidebar and the step tabs have the new look on every page, not only on Research, so that all steps match.
- Every page is centred, at one width (user decision, 24 Dec 2026). The design puts pages beside the sidebar, but on a wide screen all the empty space is then on the right. Until then only piece pages were centred, and lists and settings were 720 px wide at the left, so the page jumped sideways when you moved between them. At 1280 px, the width of the design, pages fill the space in both cases.
- Lists, tables and cards use the full width. Running text and forms on list and settings pages stop at 720 px.
- Only the page you are on is blue in the sidebar. "Write" was always blue before, so two items looked active.
- The content width stays at 1080 px at most. Wider text lines are harder to read.

## Rules learned
- A link inside text keeps its underline. Colour alone does not mark it, and the accessibility check in the browser tests fails.
- Rejected cards use grey text. Fading the whole card made the text too faint to read.
- The keyboard focus and the review keys change in the same step that opens a card (a layout effect in `ResearchStep.tsx`). When they followed a moment later, the focus could land on the card before, or a fast key could act on it.
