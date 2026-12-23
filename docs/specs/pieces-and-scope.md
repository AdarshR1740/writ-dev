# Spec: Pieces and scope
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root. In the code and in old text the scope step is still called "contract".

## Goal
A writer starts a piece from a brief and fixes its scope (a core question and the expectations it owes) before any research.

## Acceptance criteria
1. A writer can start a piece without choosing a format and open it.
   Test: `web/e2e/app.e2e.ts` (needs the local stack).
2. Starting a piece through Claude uses the single company or asks which one. It rejects an unknown or ambiguous format and a format from another company.
   Test: `mcp-server/src/writ.test.ts` (startPiece)
3. The scope needs a core question and at least one expectation before it can be confirmed. Confirming records when.
   Test: `supabase/tests/database/03_stages_contract_signoff.test.sql`
4. A format with the scope step switched off skips it. A format with no outline step goes straight to writing with one section.
   Test: same file.
5. Research is never skipped: a recipe that switches it off is corrected.
   Test: same file.
6. A browser cannot move a piece between stages directly.
   Test: same file.
7. The scope conversation is kept. A retry drops the last AI reply and answers the writer. It is refused when the workflow switches the conversation off.
   Test: `supabase/functions/ai/index.test.ts` (contract_suggest)
8. A confirmed scope is locked. The writer presses "Edit" and accepts the warning to reopen it, and that also unconfirms the outline. (A direct edit in the database reopens the scope too.) See `scope-and-single-section.md`.
   Test: `web/src/components/ScopeStep.test.tsx`
9. Only an editor sees "Delete piece…". An editor can delete a piece at any stage, including a signed-off one. Deleting needs a ticked box with the words "I understand this piece will be deleted for good." A delete that removed no row is reported as a failure. A live edit lock held by someone else blocks the delete.
   Tests: `web/src/lib/deletePiece.test.ts`, `supabase/tests/database/04_editor_only_removal.test.sql`. The dialog itself: no test.
10. A piece being deleted does not autosave.
    Tests: `web/src/lib/deleting.test.ts`, `web/src/components/WritingStep.test.tsx`

## Out of scope
- Deleting a piece through Claude (MCP). Not built.
