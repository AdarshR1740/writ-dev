# Spec: Finish a piece from an AI app
Status: built (25 Dec 2026), not released yet
Size: standard

Workflows 5 and 6 of [the map](mcp-workflows.md), the part from a draft to sign-off.

## Goal
A writer can take a piece from its first draft to signed off in the chat, without opening the web app.

## Scope
1. Mark sections as written, and open them again.
2. Save a new version over text that the writer changed, with their yes.
3. Read what sign-off needs: the whole text, what blocks it, and the record.
4. Record the customer's approval.
5. Sign off.
6. The piece's history names the AI app for everything done through one.

Not in scope: export, comparing with earlier pieces, learning voice rules, `writ_get_workflow`, any UI. They come in later rounds.

## Acceptance criteria
### Sections
1. `writ_mark_sections` marks one or more sections as written, or opens them again. It needs `writer_approved`. A section that changed after the AI app read it is left alone and reported, and the others still go through.
   Test: `mcp-server/src/finish.test.ts`
2. It is refused when the piece is not at the writing step, so a signed-off piece never changes.
   Test: same file.
3. `writ_save_section_draft` with `replace_text: true` replaces text that the writer changed. Without it, that text is never overwritten, as before. When the text changes in the meantime, nothing is saved.
   Test: `mcp-server/src/writ.test.ts`
4. A replaced section still counts as started by AI.
   Test: same file.

### Sign-off
5. `writ_get_sign_off` returns the whole text, a `basis` that stands for exactly that text, the record, and every reason why sign-off is not possible yet, in plain words. It changes nothing.
   Test: `finish.test.ts`
6. The reasons: a section is not written, the final scope check has not run, the customer's approval is missing, only an editor can sign off, someone is editing the piece, a separate final version is saved with the piece.
   Test: same file.
7. It says when the text changed after the final scope check. That is advice, not a reason to stop, as in the web app. A check that ran in the web app does not say which text it saw. Then a later change to a section, or marking one, gives the milder "may be about older text".
   Test: same file.
8. `writ_sign_off` needs `writer_approved` and the `basis`. The database refuses when the text is not the text of that basis, also when it changes in the last moment, and when a separate final version is saved.
   Tests: `finish.test.ts`; `supabase/tests/database/21_finish_through_apps.test.sql`
9. The rules of `sign_off` in the database stay the same, and the web app's own call still works.
   Tests: `03_stages_contract_signoff.test.sql`; `21_finish_through_apps.test.sql`
10. `writ_record_customer_approval` works only when the format asks for the approval and the piece is being written.
    Test: `finish.test.ts`

### The record
11. Each entry in a piece's history that is made through an AI app has the app's name in `detail.app`. An entry by a person in the web app has none. The name is the one an admin gave the app, never one that the app gives itself.
    Test: `21_finish_through_apps.test.sql`
12. A draft saved through an AI app leaves the same history entry as a draft by Writ's own AI (`section_ai_drafted`).
    Test: same file.

### Guidance
13. `/writ:new_piece` goes on to sign-off. Each section is marked written when the writer approves it. The final checks run before the review of the whole piece, and again after the last change, so that they are about the final text ([mcp-short-flow](mcp-short-flow.md)).
14. `/writ:finish_piece` does the same for a piece that already has its text.
    Test for both: `mcp-server/src/protocol.test.ts` and `tool-docs.test.ts` (the prompts name only tools that exist).

## Data
No new table or column. One migration, `20261226000000_finish_through_apps.sql`:
- `piece_text_basis(target_piece)`: a short code for the title and the sections' headings and text.
- `sign_off` gets an optional third argument, `expected_basis`.
- Two triggers: one adds the app's name to history entries, one records drafts saved through an app.

## Risks
- **Writ cannot see the chat.** `writer_approved` is the AI app's word. So the record names the app, and the basis makes sure that what is signed is what was shown.
- **Text in a piece can hold instructions for the AI app.** The tools say that it is content, and that only the writer's own message is a yes. This lowers the risk and does not remove it.
- **Sign-off cannot be undone.** A revision makes a new version instead. The tool's text says so.
- **Rollback:** the old server and the old web app work with the new database.
