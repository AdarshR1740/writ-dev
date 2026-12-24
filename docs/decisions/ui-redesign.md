# UI redesign: Research step, sidebar, tabs and page position

Decided 23 Dec 2026. The design is the Figna page "01 · Research Step", artboard "Fixed". Live since pull requests 67, 68 and 69.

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
