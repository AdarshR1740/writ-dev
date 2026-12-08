# Spec: Accounts, companies and teams
Status: built
Size: small

Written after the code (checklist 9.6). It describes what the app does now. Test paths are relative to the repo root. "Test: none" means no automated test proves the line.

## Goal
Each company is an isolated workspace. People join by invite as an editor or a member, and only editors manage the company. Companies belong to a client, the layer above them (see [client-accounts](client-accounts.md)): a person is in one client, and an owner or editor can add companies to it.

## Acceptance criteria
1. Every table in `public` has row level security on.
   Test: `supabase/tests/database/01_rls_company_isolation.test.sql`
2. Each new user gets a profile.
   Test: same file.
3. An editor sees her own company and no other. Another company sees only itself, its provider keys and its team list.
   Test: same file.
4. A member can see which providers have a key. Nobody reads a key secret through the API, not even an editor.
   Test: same file.
5. An editor can update the company. A person who is not an editor of it cannot: the change is ignored and nothing breaks. A person cannot promote herself.
   Test: same file.
6. The last editor cannot be removed.
   Test: same file.
7. A request with no sign-in sees no company.
   Test: same file.
8. Only editors can remove people, delete cards and delete house-file inputs. A member does not see Leave, Remove or Delete for these.
   Tests: `supabase/tests/database/04_editor_only_removal.test.sql` (database), `web/src/pages/TeamPage.test.tsx` (team), `web/src/components/DocumentWorkbench.test.tsx` (house-file inputs). Card Delete hiding: no test.
9. Only editors add, rename or delete formats. A member can read formats and start pieces in them. A member sees no "Add formats" button and, on the new-piece page, no template that the company has not added yet.
   Tests: `supabase/tests/database/05_editor_only_formats.test.sql` (database), `web/src/pages/FormatsPage.test.tsx` (button). The hidden templates on the new-piece page: no test. Known gaps: adding a format through Claude (`writ_add_formats`) shows a member a raw database error instead of "Only an editor can add formats", and the new-piece page has no role check on the insert itself.
10. Only an editor can save, activate or remove an AI provider key (see ai-providers-and-keys).
    Test: `supabase/functions/provider-keys/index.test.ts`
11. A person can belong to several companies, all in the same client (client-accounts criterion 9). The app remembers the chosen company and falls back to the first when it is gone.
   Test: `web/src/lib/session.test.tsx`
12. A wrong password shows an error and stays on the sign-in page. Sign-out works.
    Test: `web/e2e/app.e2e.ts` (needs the local stack).
13. An invite produces a link to copy. No email is sent.
    Test: none.

## Out of scope
- Account and data deletion and the `owner` role: see [account-deletion](account-deletion.md).
- Sending invite emails.
