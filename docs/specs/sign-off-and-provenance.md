# Spec: Sign-off and provenance
Status: built
Size: small

Written after the code (checklist 9.6). Test paths are relative to the repo root.

## Goal
A finished piece is signed off by a named person, with a plain summary of how it was made and an audit export, and it can no longer be edited.

## Acceptance criteria
1. Sign-off is refused while a section is not written, and the page says why.
   Test: `web/src/components/SignOffStep.test.tsx`
2. When the format has a final check, sign-off needs it. It is allowed once the check has run.
   Test: same file.
3. When the format needs the customer, sign-off needs it.
   Test: same file.
4. When the company keeps an editorial record, or the format's recipe requires an editor to sign off (for example the case study), a member cannot sign off and the page says so. The database enforces the same rule in `sign_off`.
   Tests: same file; `supabase/migrations/20261108000000_recipes.sql` (function, applied in CI by the `database` job). Database test of this rule: none.
5. Sign-off stops while someone else holds the final-checks lock, and when the lock cannot be taken.
   Test: `web/src/components/SignOffStep.test.tsx`
6. The pasted final version is sent with the sign-off.
   Test: same file.
7. A signed-off piece is read-only. It shows who signed and the export panel.
   Test: same file.
8. The text of a signed-off piece, and its headings, cannot be edited from a browser. A check result on a signed-off piece is still allowed.
   Test: `supabase/tests/database/03_stages_contract_signoff.test.sql`
9. The provenance summary says plainly: no sources, or how many; whether every item was approved by a person; which sections were started by AI; who approved or that there was no named sign-off; whether image prompts were written by AI and edited.
   Test: `web/src/components/SignOffStep.test.tsx` (provenance)
10. The disclosure line and the audit-trail JSON export are available.
    Test: none.

## Out of scope
- Un-signing. A revision makes a new version instead (see history-revisions-repurposing).
