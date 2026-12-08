# Spec: Account deletion
Status: approved
Size: large

Checklist item 9.9. `PRIVACY.md` (9.8) will describe this process, so this spec comes first.

## Goal
A new `owner` role can delete a person's account: sign-in stops at once, and 30 days later all personal data is erased and the company keeps its work without a name on it.

## Users and problem
- A person asks the owner to delete their account (by email). Today there is no way to do it, and the app stores an email, a display name, private Ask Writ chats and per-person usage rows.
- The owner needs one safe, audited action. A mistake must be undoable for 30 days.
- Companies need their pieces to stay usable after a person leaves.

## In scope
- A new company role `owner`. An owner can do everything an editor can, plus request, cancel and view account deletions.
- Request deletion: the account is locked at once. Erasure is scheduled for 30 days later.
- Cancel deletion within 30 days: the account works again.
- Erase after 30 days: personal data removed, the rest anonymized.
- An audit record of each request, cancel and erase, without the person's email.
- Owners see a "Deletion requests" list on the Team page (name, requested date, erase date, Cancel button).
- Wording for `PRIVACY.md`: backups keep copies until they expire.

## Out of scope
- A self-service "Delete my account" button. Only an owner starts a deletion.
- Purging old backup dumps. They expire on their own schedule.
- Deleting a whole company.
- Removing personal data that people typed into pieces, voice documents or cards. That is company content.
- Emailing the person. The owner tells them.
- A data export for the person (a separate item, if wanted).

## Rules (the owner's decisions, 2026-12-08)
- Delete personal data. Keep company pieces. Show "Deleted user N" as author (N is a number, no first name or other part of the name is kept; decided 2026-12-08).
- Keep pieces, usage totals and the audit trail, without identity.
- 30-day grace period.
- Backups: copies stay until old dumps expire.
- A new role with editor power plus deletion power.

## Assumptions (check these)
- An account is global, but roles are per company. So an owner can erase a person only if every company that person belongs to has the requester as an owner. Otherwise the request is refused. (Criterion 4.) **Replaced** by [client-accounts](client-accounts.md), criteria 28 to 31 (the client check replaces the every-company rule).
- The first owner is set by hand with SQL for the existing company. An owner can make another person an owner. The last owner cannot be removed or demoted, like the last editor today. **Replaced** by [client-accounts](client-accounts.md), the client owner is set by the migration; criterion 3 (last owner of a company) still holds.
- An owner counts as an editor in every existing check (27 places use `role = 'editor'` or `is_editor`).

## Acceptance criteria
Each line gets a test. "DB" is a pgTAP file in `supabase/tests/database/`. "Web" is a Vitest file next to the page.

### Role
1. `memberships.role` and `invitations.role` accept `owner`. Test: DB.
2. An owner passes every check that an editor passes (remove people, formats, provider keys, sign-off, house file). Test: DB, one case per check, plus `provider-keys` function test.
3. The last owner cannot be removed or demoted. Message: "A company needs at least one owner." The data stays unchanged. Test: DB.
4. A person who is not an owner cannot request, cancel or list deletions: the call fails with "Only an owner can delete accounts." and nothing changes. Test: DB. **Replaced** by [client-accounts](client-accounts.md), criterion 28.

### Request
5. `request_account_deletion(target)` by an owner sets `deletion_requested_at` and `erase_after` (now + 30 days) on the profile, and writes an audit row. Test: DB.
6. If the target belongs to a company where the requester is not an owner, the call fails with "This person also belongs to another company. Ask that company's owner." and nothing changes. Test: DB. **Replaced** by [client-accounts](client-accounts.md), criterion 31 (the rule is removed).
7. A request fails if the target is the last owner of any company they belong to, whoever asks (including the target). Message: "This person is the last owner of a company. Make another owner first." Nothing changes. Test: DB. Now unreachable: the client owner is an owner of every company and cannot be deleted (client-accounts criterion 30), so no one else is a last owner.
7a. A company whose last member is erased stays, with its pieces and no members. Nothing is deleted. Test: DB.
8. In the same database transaction as criterion 5, the function sets `auth.users.banned_until` to 100 years from now (GoTrue reads a timestamp, so not `infinity`) and deletes the person's rows in `auth.sessions` and `auth.refresh_tokens`. Signing in then fails. The sign-in page shows the message Supabase returns for a banned user, replaced by: "This account is scheduled for deletion. Ask your owner to cancel it." (the web app maps the ban error to this text). Test: DB (ban set, sessions gone); Web (message mapping).
9. A second request for the same person changes nothing and returns the existing erase date. Test: DB.
10. If any part of criterion 5 or 8 fails, the whole transaction rolls back: no mark, no ban, no audit row. The owner sees "Could not lock the account. Nothing was changed. Try again." Test: DB with a forced error.

### Cancel
11. `cancel_account_deletion(target)` by an owner clears both dates, sets `banned_until` back to null and writes an audit row, in one transaction. The person can sign in again. Test: DB.
12. Cancel after erasure is not possible: "This account is already erased." Test: DB.

### Erase
13. `erase_due_accounts()` handles each profile whose `erase_after` has passed and `erased_at` is null. For each, in one transaction:
    - sets `profiles.email` to `deleted-<id>@deleted.invalid` and `display_name` to `Deleted user N`, and sets `erased_at`. N comes from a new database sequence, so it is unique across the whole system and never reused (for example "Deleted user 1", "Deleted user 2"). The same person keeps the same N in every company;
    - in `auth.users`: sets `email` to the same placeholder, clears `raw_user_meta_data` and `raw_app_meta_data` (display name, provider), keeps `banned_until` 100 years ahead; deletes the person's `auth.identities`, `auth.sessions` and `auth.refresh_tokens`;
    - deletes the person's memberships, `ask_messages`, and invitations sent to their email;
    - sets `usage_events.user_id` and `edit_locks.holder_user` to null, and clears `edit_locks.holder_label`;
    - removes names and labels the person left in `piece_events.detail` (keys such as `from`, `to`, `label`, `name`; the full list is built in step 3 of the Plan by reading every migration);
    - keeps pieces, sections, cards and revisions. Every column that points to a profile (`created_by`, `updated_by`, `decided_by`, `confirmed_by`, `reviewed_by`, `signed_off_by`, `actor`, `invited_by` and similar) stays and now points to the anonymized profile, which shows "Deleted user N".
    Test: DB, one assertion per line. Two people erased in the same run get different numbers.
14. A DB test finds every foreign key that points to `profiles(id)` from the system catalog (`pg_constraint`). Each one must be on a list of "kept as anonymized" or "deleted or nulled" columns in the test. A new column without a decision fails the test. Test: DB.
15. If any step fails, the transaction rolls back. The profile stays locked (ban on, `erase_after` unchanged) and the next run retries it. The failure is logged without personal data. Test: DB with a forced error.
16. The run is safe to repeat: an already erased profile is skipped. Test: DB.
17. After erasure, a search for the old email and old display name finds nothing in these places: `public.profiles`, `public.invitations.email`, `public.ask_messages.content`, `public.piece_events.detail`, `public.edit_locks.holder_label`, `auth.users` (`email`, `raw_user_meta_data`, `raw_app_meta_data`) and `auth.identities.identity_data`. Test: DB (the old values are searched in those columns, and compared). Free text that people typed in pieces and cards is out of scope.
18. Company totals still match: spending totals in the company are the same before and after. Test: DB.
19. A company member who opens a piece the person wrote sees "Deleted user N" as the author, and two pieces by two erased people show two different numbers. Test: Web.

### Screens
20. The Team page shows "Deletion requests" to owners only. Members and editors do not see it. Test: Web. **Replaced** by [client-accounts](client-accounts.md), criterion 33.
21. The app's own confirm dialog (not the browser's) asks before a request: "Delete <name>? They will be locked out now and erased on <date>. You can cancel until then." Cancel in the box changes nothing. Test: Web.
22. After a request, the list shows the new row with the erase date, and the person's team row says "Deletion scheduled". Test: Web.

### Audit
23. Each audit row has: action, requester id, target id, the company ids the requester owned that the target belonged to, time. It has no email and no name. Test: DB.
24. An owner reads an audit row only when they own every company in its company ids. Nobody else reads any. Test: DB. **Replaced** by [client-accounts](client-accounts.md), criterion 32.

## Edge cases
- A person with no memberships cannot be deleted by anyone (no owner relation to check). They hold no company data; only the owner of the database can remove them by hand.
- The "already erased" message shows to any signed-in caller who names an erased id. It reveals nothing but that state. **Replaced by [client-accounts](client-accounts.md) criterion 29: the client check runs first, so a caller outside the client gets "Person not found."**
- Two owners request the same person at once: one wins, the other gets criterion 9.
- The person is deleted while holding an edit lock: the lock is released at lock time (request) and again at erase (criterion 13).
- The person is the only author of a signed-off piece: the piece stays signed off. The sign-off name shows "Deleted user N".
- A rolled-back erase may skip a number (a sequence does not roll back). Gaps are fine.
- An invitation for the erased email is later sent again: this works as a new account. Nothing links it to the old one.
- Pending invitations the person sent (`invited_by`): kept, now pointing to the anonymized profile.
- The job misses days (VM off): the next run erases everything that is due.
- The person's email is re-used for a new sign-up inside the 30 days: sign-up fails because the old account still exists. Cancel or wait.

## Screens
Team page, "Deletion requests" block (owners only):
- Loading: "Loading deletion requests."
- Empty: "No deletions are scheduled." No action is needed. Each person row has a "Delete account" action in its menu.
- Error: "Could not load deletion requests. Try again." with a Retry button.
- State checks: a request appears at once and survives a reload. Cancel removes the row. Counts match the list.
- Running actions: the button is disabled with "Working..." until the call ends. On failure the message from criteria 6, 7 or 10 shows and the page keeps its state.

## Data stored and why
- `profiles.deletion_requested_at`, `profiles.erase_after`: to run the 30-day timer. Cleared on cancel.
- `profiles.erased_at`: to skip erased profiles and refuse cancel.
- `deleted_user_seq` (new sequence): to give each erased person a number. It holds no personal data.
- `account_deletion_audit` (new table): proof that a request was made and by whom. No personal data.
- Collected nothing new about people.

## Encryption needed
- In transit: HTTPS, unchanged.
- At rest: unchanged. The audit table holds ids and times only.
- Backups: encrypted already. Old dumps still hold the erased data until they expire (see Risks).

## Data changes
One new migration, numbered after the highest in `supabase/migrations/` (check with `ls supabase/migrations | tail -1`). No applied migration is edited.
- Allow role `owner` in the `memberships` and `invitations` check constraints.
- Update `is_editor` and any policy or trigger that tests `role = 'editor'` to accept `owner`. Do the full list from `grep -n "is_editor\|role = 'editor'" supabase/migrations/*.sql`, one test each.
- Add `deletion_requested_at`, `erase_after`, `erased_at` to `profiles`.
- No foreign key change. The `auth.users` row is kept and scrubbed in place (criterion 13), not deleted. This avoids orphan profiles and the cascade into `created_by` columns that cannot be null. The `on_auth_user_created` trigger and the profile backfill stay as they are.
- Add the sequence `deleted_user_seq`.
- Add `account_deletion_audit` (with `company_ids uuid[]`) and the functions `request_account_deletion`, `cancel_account_deletion`, `erase_due_accounts`. The functions are `security definer`, with `search_path` set, because they write to the `auth` schema. Only `request` and `cancel` are callable by signed-in users (they check the owner role inside). `erase_due_accounts` is callable by the service role only.
- Existing `owner` setup: a one-line SQL for the first owner is in `docs/reference/runbook.md`, not in the migration.

## Risks
- Missed `role = 'editor'` check: an owner is blocked from an editor action. Mitigation: one test per check in criterion 2, and a repo grep in review.
- Security definer functions write to `auth`: a mistake could scrub the wrong user. Mitigation: owner check inside, one target id, DB tests for each criterion, secure-reviewer before commit.
- A ban blocks new sign-ins and refresh. A session token already issued still works until it expires (the Supabase default is 1 hour). Accepted. Say so in the runbook.
- Backups: Oracle dumps expire after 30 days (lifecycle rule). The private `writ-backups` GitHub repo keeps only the last 14 files (history is squashed by `deploy/backup.sh`). So old dumps hold the data for at most 30 days. State this in `PRIVACY.md`.
- Locking by ban: if the sign-in block fails to apply, the person can still sign in. Mitigation: criterion 10 refuses to mark the profile.
- Wrong person deleted: 30 days to cancel. The audit row says who asked.

## Plan
One commit per step, on branch `feat/account-deletion`. The migration ships in this same branch unless the owner wants it alone.
1. Migration: role `owner`, `is_editor` and policy updates, last-owner trigger. DB tests.
2. Migration: profile columns and audit table. DB tests.
3. Functions: request, cancel, erase. First list every column that points to a profile and every text or jsonb column that may copy a name (read all migrations, not only those named here). DB tests, including criterion 14.
4. Scheduled run: a systemd user timer on the VM calls `erase_due_accounts()` daily with the service role (same pattern as backups). Doc in `docs/reference/runbook.md`.
5. Web: Team page block, confirm box, sign-in message for a banned user, author shows "Deleted user N". Vitest tests.
6. Docs: update `accounts-and-teams.md`, the specs README, the checklist (tick 9.9), and give `PRIVACY.md` the facts.

## Open questions
None. Resolved by the owner on 2026-12-08:
1. The `owner` role is per company, with the "all companies" rule in criterion 6.
2. Backups: state the real retention in `PRIVACY.md` (Oracle 30 days; the `writ-backups` repo keeps the last 14 files, history squashed). No pruning item is needed.
3. The lock message tells the person to ask their owner. It does not show an email.
