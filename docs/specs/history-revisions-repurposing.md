# Spec: History, revisions and repurposing
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root. This feature has almost no automated tests.

## Goal
Every piece has a readable ID and versions. A finished piece can be revised, reviewed on a schedule, or turned into other pieces.

## Acceptance criteria
1. Every piece has a readable ID such as `NL-0042` and a version number.
   Test: none.
2. The History page lists each piece with its versions, where it came from and what was made from it. Any two versions compare as a redline.
   Test: none.
3. Deleting a piece warns when a newer version exists, and says the earlier version comes back for a revision.
   Test: `web/src/lib/deletePiece.test.ts` (versionNote)
4. A finished piece gets a review date from the interval set under Team. Due pieces show under History, Review due, where they can be confirmed "still accurate" or revised.
   Test: none.
5. Revise tags the old version "Revised" and links it to the new one. The writer chooses the original or the current workflow and which approved research carries over. Text, outline and scope come across. One new version is open at a time.
   Test: `supabase/tests/database/25_finished_pieces.test.sql`
6. Repurpose has three shapes: split, adapt and combine, each with a "specific requirements" field. Carried research stays approved.
   Test: `supabase/tests/database/25_finished_pieces.test.sql`

From an AI app: [mcp-finished-pieces](mcp-finished-pieces.md).

## Out of scope
- Un-signing a piece.
