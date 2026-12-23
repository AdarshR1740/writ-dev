# Spec: Editor toolbar and heading levels
Status: built
Size: medium

## Goal
The section editor has the text tools a writer expects from Google Docs, and what it makes looks the same in the read-only views and in every export.

## Scope
1. The toolbar, in this order: text style menu; bold, italic, underline, strikethrough, link, quote; decrease and increase list indent; bulleted and numbered list; table; clear formatting; undo and redo.
2. Lists inside lists, quotes, underline, strikethrough and H5 in the Complete draft view, the signed-off view, and the HTML, Markdown and Word exports.
3. Heading levels that depend on the format: a one-section format has the piece's title (H1) above the text.

Not in scope: text alignment and indented paragraphs (Markdown cannot hold them), text colour and fonts. Find and replace came later: `find-replace.md`.

## Acceptance criteria
1. The style menu offers normal text and only the headings the section may use: H2 to H5 in a one-section format, H3 to H5 in a section, H4 and H5 in a sub-heading. The format's outline setting decides, not the number of sections.
   Test: `web/src/lib/headingRule.test.ts`, `web/src/components/RichEditor.test.tsx`
2. Tab and Shift+Tab move a list item in and out. Tab never leaves the editor from a list. Outside a list it does.
   Test: `web/src/components/RichEditor.test.tsx`
3. Numbered lists go 1, a, i by depth and bullets go disc, circle, square, then start again.
   Test: `web/src/lib/exportDoc.test.ts` (exports). On screen: none.
4. Everything the editor writes is read back the same, and every export keeps it.
   Test: `web/src/lib/richExtensions.test.ts`, `web/src/lib/sectionMarkdown.test.ts`, `web/src/lib/exportDoc.test.ts`, `web/src/components/Links.test.tsx`
5. Clear formatting removes text formatting and headings. Links, lists and quotes stay.
   Test: `web/src/components/RichEditor.test.tsx`
6. In a one-section format the heading above the text is the piece's title. An edit changes the title and the section's heading together. An older piece where the two differ asks the writer which to keep.
   Test: `web/src/components/WritingStep.test.tsx`
7. AI drafts and revisions of a one-section piece use ## for main parts, in the app and in the connector. A post, caption, script or email has no headings.
   Test: `supabase/functions/ai/prompts.golden.test.ts`, `mcp-server/src/writ.test.ts`. What the model does with it: none.
8. Opening a section, clicking in it, or locking and unlocking it is not an edit: nothing is saved and its checks stay current. The cursor starts at the beginning, and stays in place when the text changes from outside.
   Test: `web/src/components/RichEditor.test.tsx`
9. The end of the toolbar says "unsaved", "saving…" or "saved", and stays in view while the text scrolls. The same words stay under the text, by the word count. A read-only section has no toolbar, so there only the words under the text show.
   Test: `web/src/components/RichEditor.test.tsx`
10. The table button opens a grid to pick the size, from 1 × 1 to 10 × 10 (columns × rows), by mouse or arrow keys and Enter. The first row is the header, because a Markdown table always has one. Escape and a click elsewhere close it.
   Test: `web/src/components/RichEditor.test.tsx`

## Data
No migration. Section text stays Markdown. Underline is stored as `<u>`, because Markdown has no mark for it.
