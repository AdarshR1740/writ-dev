# Spec: Find and replace in the section editor
Status: built
Size: small

## Goal
A writer can find a word or phrase in the section they are editing and replace one match or all of them.

## Scope
1. A toolbar button and Ctrl+H open a box under the toolbar: Find, Replace with, previous, next, Replace, Replace all, Close.
2. It searches the open section only. In a one-section piece that is the whole text.

Not in scope: searching all sections of a piece, match case, whole words, patterns. Ctrl+F stays the browser's own search.

## Acceptance criteria
1. Every match is highlighted, the current one more strongly, with a count ("2 of 5"). Case is ignored. No match says "No results".
2. A match is found when part of it is formatted (**wr**iter), and in lists, quotes and tables. It never spans two paragraphs or cells.
3. Enter and Shift+Enter in Find go to the next and previous match, and wrap around.
4. Replace changes the current match and moves to the next one. It never matches inside the text it just put in.
5. Replace all changes every match and says how many. One Undo brings them all back.
6. The new text keeps the formatting and link of the first letter it replaces. An empty replacement deletes the match.
7. Opening the box with a word selected searches for that word. Escape closes the box, clears the highlights and selects the current match.
8. A read-only section has no find and replace, and locking a section closes the box.
9. The box stays in view under the toolbar while the text scrolls.

Tests: `web/src/components/RichEditor.test.tsx` (1 to 8). Criterion 9: checked in the browser.

## Data
No migration. Highlights are never part of the text or what is saved.
