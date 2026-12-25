# Spec: Scope read view and the one-section writing page
Status: built
Size: medium

## Goal
A confirmed scope reads as text, not as a form. A piece with one section shows its text at once, without a section list.
Mockups: Figna pages 06 and 07. They set the placement only, not the fonts or sizes. Desktop only.

## Acceptance criteria
Scope step
1. A confirmed scope shows the core question and the points as text, with the number of points. Its buttons are "Ask AI", "Edit" and a "…" menu with "Clear scope…". The footer has "Go to <the piece's current step> →".
2. "Edit" opens a window that says the scope is already confirmed and what must be done again. "Cancel" changes nothing. "OK" reopens the scope and opens the edit view. "Clear scope…" and a suggestion from the AI ask the same way.
3. When an outline is used and writing has started, or the piece is signed off, the window gives the reason and has only "OK". Nothing is reopened.
4. A new scope and a reopened scope use the same edit view, with "Confirm scope" as the main button. "Save changes" (saves, does not confirm) and "Discard changes" show only when there are unsaved edits.
5. Each point is one row: drag handle, number, text, remove. Boxes grow with their text. Points are reordered by dragging only.

One-section piece (any format, with or without an outline step)
6. There is no section list. It comes back when the piece has a second section.
7. There is no card above the editor. The section's direction is under its heading. The points of the scope are there too, or in the panel "Points and sources" while it is open (changed by [writing-redesign](writing-redesign.md), 25 Dec 2026).
8. After "Write using AI" the editor opens, not the "Complete draft" page.
9. The button says "Mark as written". The words "Not marked as written yet" are gone (25 Dec 2026).

Tests: `web/src/components/ScopeStep.test.tsx` (1 to 5), `web/src/components/WritingStep.test.tsx` (6 to 9). Growing boxes and a real mouse drag: browser only.

## Data
No migration. "OK" calls the existing `reopen_contract`.
