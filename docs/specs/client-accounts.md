# Spec: Client accounts
Status: approved
Size: large

A new layer, the **client**, sits above companies. Writ staff invite a client. The client owner then runs its own companies and people. Writ staff (platform admins) can read everything to diagnose problems. This changes who may delete accounts: see "Changes to other specs".

## Goal
Writ sells to clients (for example agencies). Each client owns many companies, with its own team and per-company roles, and Writ admins can read all clients' data in a logged, read-only way.

## Users and problem
- **Platform admin** (the Writ owner and staff): needs to see any client's data to fix problems, and to invite new clients. Today there is no admin view and anyone can create a company.
- **Client owner**: the person who accepted a client invite. Runs the client: invites people, deletes accounts, and is owner of every company.
- **Team person**: has a role per company (owner, editor or member). The role can differ between companies of the same client.
- Today there is no client. The deletion rule "owner of every company the person is in" does not fit an agency with many companies.

## Words
- **Client**: one customer of Writ. Has a name and one client owner.
- **Client owner**: owner of the client and, automatically, owner of every company in it.
- **Company**: a workspace of documents and pieces. Belongs to exactly one client. Roles per company stay `owner`, `editor`, `member`.
- **Platform admin**: a person listed in `platform_admins`. Not part of any client.

## In scope
- Table `clients`; every company belongs to one client.
- One client per person: `profiles.client_id` and `profiles.client_role` (`owner` or `member`).
- Client invite made by a platform admin, as a link to copy (no email sent). Accepting it creates the client and makes the person its client owner.
- The client owner, and any person who is an owner or editor in a company of the client, can create companies. Members cannot. The creator of a company becomes its `owner`, and the client owner is added as `owner` too.
- Client owner has an `owner` membership in every company of the client, and cannot be removed or demoted there.
- Existing company invites (editor, member, owner) keep working. Accepting one adds the person to the invited company's client.
- Different roles per person per company (already true; stays true).
- Platform admin area: client list, read-only company view, access log. Every admin read is logged.
- Client owner sees the access log rows about their own client.
- Account deletion: the client owner requests, cancels and lists deletions for people in their client.
- Migration of existing data into one client.
- A "needs an invitation" screen for signed-in people with no client.

## Out of scope
- Billing, plans, seats, limits on companies or people.
- Moving a person or a company between clients. Transferring client ownership. Deleting a whole client. An admin does these by SQL for now.
- A person in two clients (a freelancer uses one login per client).
- Admin edit tools or "sign in as the client". Admin is read-only.
- Sending emails.
- Closing open sign-up in Supabase (see Risks).
- Logging reads made by SQL in the Supabase editor (the database owner is outside the app).

## Acceptance criteria
Each line gets a test. "DB" is a pgTAP file in `supabase/tests/database/`, "Web" is a Vitest file, "Edge" is a Deno test.

**Clients and people**
1. Every company has a client. A company cannot be created without one. Test: DB.
2. A person is in at most one client (one `client_id` on the profile). Moving a person to a second client by an invite fails and changes nothing. A signed-in user cannot change their own `client_id` or `client_role` through the API. Test: DB.
3. A client has exactly one client owner. The client owner cannot be removed from the client or demoted. Message: "The client owner cannot be removed." Test: DB.
4. A person in client A reads nothing of client B: not `clients`, `companies`, people, pieces, documents, nor `client_invitations`. A person reads only their own client's row in `clients`. `client_invitations` is readable by nobody through the API (admins and the accept function use `security definer`), so a token cannot be read. Test: DB, in the isolation file.

**Client invite and onboarding**
5. Only a platform admin can create a client invite. Anyone else fails with "Only a platform admin can invite a client." and no row is made. Test: DB.
6. A client invite holds the client name and the invited email. It expires after 14 days and works once. Test: DB.
7. Accepting a valid client invite, signed in with the invited email, creates the client with that name and makes the person its client owner. All in one transaction. If any part fails, nothing is created. The email must be confirmed (`auth.users.email_confirmed_at` is set). If not: "Confirm your email first, then open the link again." and nothing is created. Test: DB, with a forced error and an unconfirmed user.
8. A client invite for a different email, an expired one, or a used one fails. Messages: "This invitation is for a different email.", "This invitation has expired.", "This invitation was already used." Test: DB.
9. If the invited person already belongs to a client, accepting fails with "This email already belongs to a client. Sign in with a different email." Nothing changes. Test: DB.
10. A signed-in person with no client and no valid invite sees the screen "You need an invitation to use Writ. Ask your team's owner or Writ for a link." and nothing else. Test: Web.

**Companies**
11. The client owner, and a person who is `owner` or `editor` in at least one company of the client, can create a company in that client. Others (members only) fail with "Only an owner or editor can add companies." and no company is made. A person with no client fails with the "You need an invitation" rule (criterion 10 text). This also applies to the MCP tool `writ_create_company`: it shows that same message. The tool text that says "makes you editor" changes to "makes you owner" in `mcp-server/src/writ/setup.ts`, `mcp-server/src/tool-docs.ts`, `mcp-server/src/prompts.ts` (the "NO COMPANY" prompt gets the line: "Ask an owner or editor of your team to add a company, or ask Writ for an invite."), `mcp-contract.json`, `web/src/lib/mcpTools.generated.ts` and the MCP `README.md`. Test: DB; MCP test for the tool and the prompt.
12. A new company gets the five starting documents as today, the creator as `owner`, and the client owner as `owner` (one row if they are the same person). Test: DB.
13. When a client gets a client owner, or a company is added, the client owner has an `owner` membership in every company of the client. Test: DB.
14. Nobody, including a company owner, can remove or demote the client owner's membership in a company of that client. Message: "The client owner cannot be removed." Test: DB.
15. A company still needs at least one owner. The last-owner rule from account deletion stays. Test: DB (existing).

**Roles per company**
16. A person can be `owner` in one company and `member` in another company of the same client. Each company's checks use only that company's role. Test: DB.
17. Inviting an existing client person to a second company adds a membership with the chosen role and keeps their other roles. Erasing a person (account deletion) clears their `client_id` and `client_role`, and replaces their address in any `client_invitations` row with `erased`. The new triggers (criteria 2, 3, 14) skip their checks during an erase, using the same `writ.erasing` switch as the existing ones, so an erase does not fail. Test: DB.
18. Accepting a company invite by a person with no client puts them in the invited company's client. Accepting it by a person in a different client fails with the message in criterion 9. Test: DB.
19. An editor or owner of a company can invite, as today. Only an owner can invite an owner (as today). Test: DB (existing, kept green).

**Platform admin**
20. Platform admins are set only by SQL in `platform_admins`. The app has no way to add one. A signed-in user cannot insert, update or delete in that table. Test: DB.
21. Admin functions (`admin_list_clients`, `admin_read_company`, `admin_list_access_log`) fail for a non-admin with "Not allowed." and return nothing. Test: DB.
22. Admin reads only. No admin function inserts, updates or deletes company data. An admin has no extra rights through the normal app (RLS): an admin who is in no client sees no company in the normal app. Test: DB.
23. Each admin read writes one row to `admin_access_log` (admin, client, company, action, time) in the same call. `action` is one of `list_clients`, `read_company`, `list_log`. `client_id` and `company_id` are null when the call has none (the list calls). If the log row cannot be written, the call fails and returns no data. Test: DB, with a forced error.
24. `admin_read_company(company_id, page)` returns: company name; team (display name, email, company role); pieces (id, title, status, section text), 50 per page; context documents; usage totals per month. It never returns provider key secrets or Ask Writ chats. `admin_list_clients` returns client name, client owner email, company count, person count, and also the client id and the company ids and names (so the admin screen can open a company). Test: DB (the result has exactly these fields).
25. Nobody can edit or delete a log row through the app, including admins and client owners. Test: DB.
26. A client owner reads the log rows of their own client, and no others, through `client_access_log()`. It shows the time, the company and the action, and the label "Writ staff" instead of the admin's identity. Only admins see the admin's id. Nobody else reads log rows. Test: DB.
27. The route `/admin` for a non-admin shows "Only a platform admin can open this page." Test: Web.

**Account deletion (replaces the owner-based rules)**
28. Only the client owner can request, cancel or list deletions for people in their client. Others fail with "Only a client owner can delete accounts." and nothing changes. Test: DB.
29. The client check runs first. A target outside the requester's client, or an unknown id, fails with "Person not found." and nothing changes. The message does not say whether the person exists or was erased. The old message "This account is already erased." is shown only after the client check passes. Test: DB.
30. The client owner cannot be the target of a deletion, by anyone in the app. Message: "The client owner cannot be deleted. Ask Writ to close the client." Test: DB.
30a. A platform admin who is a member of the client cannot be the target of a deletion request either. Message: "A Writ admin cannot be deleted here. Ask Writ." Nothing changes (no ban, no erase date). Test: DB (`14_deletion_skips_platform_admins.test.sql`).
31. A request, cancel and erase behave as in `account-deletion.md` (30 days, ban, audit, scrub) once criteria 28 to 30 pass. The old rule "requester must own every company of the person" is removed. Test: DB (existing files 06 to 08, updated).
32. Audit rows get a `client_id`. The client owner reads the rows of their client. Nobody else does, except admins. Test: DB.
33. The Team page shows "Deletion requests" and "Delete account" to the client owner only. A company owner who is not the client owner sees neither. Test: Web.

**Migration**
34. The migration creates one client, named after the oldest company, for all existing companies. The person who created that company becomes the client owner. If that person is null or erased, the earliest-joined `editor` or `owner` of that company is used. If there is none, the migration stops with an error and changes nothing. Every existing person is placed in that client. Existing roles stay. Test: DB (build the old shape, run the backfill, check counts, and the fallback).
35. If there are no companies, the migration creates no client. Test: DB.
36. After the migration, no company has a null `client_id`. A second run does nothing (idempotent). Test: DB.

## Edge cases
- Two admins invite the same email twice: both invites are valid. The first one accepted wins. The second fails with the message in criterion 9 if the person then has a client.
- A client owner creates a company while a second tab does the same: both succeed. No limit.
- A client owner invites someone who has no account yet: same as today (the person signs up with that email, then opens the link).
- A person invited to company A of client X and also to a company of client Y: the first accepted wins. The second fails with the criterion 9 message.
- A client owner's own account is deleted by an admin by hand: out of scope, in the runbook.
- A person with no memberships but in a client can be deleted (they are in the client). This replaces the old rule that nobody could delete them.
- A platform admin who also signs up as a normal user: allowed. In the normal app they are just a person with no client.

## Screens
**Admin area (`/admin`, admins only)**
- Loading: "Loading clients..."
- Empty: "No clients yet. Invite one." One button: "Invite a client".
- Invite a client: fields client name and email. After "Create invite" the link shows with a Copy button. Same pattern as the team invite.
- Clients list: name, client owner email, number of companies, number of people. Click a client for its companies. Click a company to read its pieces and documents, read-only, with a banner "Read-only admin view. This visit is logged."
- Access log tab: time, admin, client, company, what was read.
- Error: "Could not load. Try again." with a Retry button. Typed input is kept.

**Accept a client invite (`/client-invite/<token>`)**
- Loading: "Checking your invitation..."
- Error: the exact messages of criteria 7 to 9, then a Sign out button. A wrong or unknown token: "This invitation was not found."
- Success: goes to the Client page.

**Needs an invitation (signed in, no client)**
- Loading: "Loading..."
- Shows only: "You need an invitation to use Writ. Ask your team's owner or Writ for a link." and a Sign out button.

**Client page (owners and editors; members do not see it), under the company picker**
- Lists the client's companies. Button "Add a company" (the existing new-company page).
- Empty (just after accepting the invite): "Add your first company to start." One button: "Add a company."
- Loading: "Loading your companies..." Error: "Could not load. Try again." with Retry.
- Shows "Admin access log" to the client owner only: time, company, action, and "Writ staff". Empty: "No admin visits."

**Team page (per company)**
- As today. The client owner's row shows the label "Client owner" and has no Remove or role control.
- "Deletion requests" and "Delete account" show only to the client owner.

State checks: a created invite reopens in the list; the client count equals the list; a new company appears in the picker at once.

## Data stored and why
- `clients` (id, name, created_at, created_by): the tenant boundary. The name is what the admin typed.
- `profiles.client_id` and `profiles.client_role` (`owner` or `member`): one client per person, and who the client owner is. No separate members table.
- `client_invitations` (id, client_name, email, token, created_by, created_at, expires_at, accepted_at, client_id when accepted): onboarding by link.
- `companies.client_id` (not null): which client owns the company.
- `platform_admins` (user_id): who may use the admin functions. Set by SQL.
- `admin_access_log` (id, admin_id, client_id null, company_id null, action, created_at): proof of each admin read. Append only. Kept for 12 months, then deleted by hand (no timer in this spec): the delete needs `alter table admin_access_log disable trigger admin_access_log_no_change` first, as the database owner (put this in the runbook, step 8). A read of an unknown company id fails and is not logged (the failed call rolls its log row back). The client owner's log shows the latest 200 rows.
- `account_deletion_audit.client_id`: lets the client owner read its audit rows.
- No new personal data beyond emails already stored. The log holds the admin's id, not content.

## Encryption needed
- In transit: HTTPS, as today.
- At rest: host-level, as today. No field-level encryption added. Backups stay encrypted as in `docs/reference/backup.md`.

## Data changes
New migrations only, numbered after the highest in `supabase/migrations/` (check with `ls supabase/migrations | tail -1`). Never edit an applied one.
1. Tables above; `companies.client_id` added nullable, backfilled, then set not null in the same migration.
2. Backfill (criteria 34 to 36). The client owner is `created_by` of the oldest company (fallback in criterion 34). Their `owner` membership is added to every company. All other people get `client_id` and `client_role = 'member'`.
3. Triggers: the client owner cannot be removed or demoted; the client owner's membership in each company cannot be removed; profile client columns cannot be changed through the API. All skip during an erase (`writ.erasing`).
4. Replace `create_company`, `accept_invitation`, `request_account_deletion`, `cancel_account_deletion`, and the audit read policy. Use `create or replace` or drop and recreate, in a new file.
5. New functions: `create_client_invitation`, `accept_client_invitation`, `admin_list_clients`, `admin_read_company`, `admin_list_access_log`. Admin functions are `security definer` with `search_path` set. They check `platform_admins` inside and write the log row first.
6. RLS: on for every new table. `clients`: a person reads only their own client's row; no API writes. `client_invitations`: no API access at all. `platform_admins` and `admin_access_log`: no API access except through the functions in criteria 21 to 26. Admin gets no broad `select` policy on company data. Admin reads go only through the admin functions, so each read is logged. A trigger on `profiles` blocks API changes to `client_id` and `client_role`.
7. Runbook: step "set the first owner by SQL" is removed. A step "add a platform admin by SQL" is added. Old tests that assume an owner is set by hand are updated.

## Risks
- A missed check: an admin function that skips the log. Mitigation: one DB test per function for the log row; a repo grep in review.
- Open sign-up stays on. A stranger can create a profile with an email. They see only the "needs an invitation" screen, and no company data. Mitigation: later, close sign-up and create users from invites. Not in this spec because invite links rely on self sign-up today.
- Admin access to client data is a trust and legal point. Mitigation: it is logged and visible to the client owner. The privacy page and terms (checklist 9.8) must say it. Do not onboard an outside client before that.
- Backfill picks the wrong client owner. Mitigation: it uses the creator of the oldest company; the user checks the result before the deploy (dry run on a copy, counts in criterion 34).
- Email confirmation: local config has `enable_confirmations = false`. Criterion 7 checks `email_confirmed_at` itself, so a client owner needs a confirmed address. Before the first outside client, the hosted project must have email confirmation on, or the invite flow cannot complete. Check this in the dashboard.
- Rewriting applied account-deletion functions. Mitigation: a new migration, and the existing tests 06 to 08 updated and run in CI.
- Rollback: tables and columns are additive. The old functions come back by a new migration. A safety copy is taken by `deploy.sh` before it applies migrations.

## Changes to other specs
- `account-deletion.md`: criteria 4, 6, 7, 20, 24 and the first-owner rule change to the client owner (criteria 28 to 33 here). Update it in the same branch, and mark the replaced lines.
- `accounts-and-teams.md`: add the client layer; criterion 11 (a person can belong to several companies) stays, with the "same client" limit.
- `docs/reference/runbook.md` and the checklist (9.9, and a new line for this spec).

## Plan
One branch `feat/client-accounts`, one commit per step. Each step runs its tests first.
1. Tables, `companies.client_id`, backfill, triggers (criteria 1 to 4, 13, 14, 34 to 36). DB tests.
2. `create_company`, company invite acceptance, `create_client_invitation`, `accept_client_invitation` (criteria 5 to 12, 16 to 19). DB tests.
3. Platform admin tables and functions with the log (criteria 20 to 26). DB tests.
4. Account deletion moves to the client owner (criteria 28 to 32). Update tests 06 to 08.
5. Web: needs-invitation screen, client page, accept-client-invite page, Team page labels and gating (criteria 10, 33). Web tests.
6. Web: admin area (criterion 27). Web tests.
7. MCP tool `writ_create_company` check (criterion 11). MCP test.
8. Docs: this spec, `account-deletion.md`, `accounts-and-teams.md`, runbook, checklist.

## Open questions
Resolve before code starts.
- None. Decided by the owner on 2026-12-08: all suggestions accepted (client owner is owner of every company; admin read-only and logged; invite-only with a link; one client per person; client owner deletes accounts; existing data in one client; no limits).
- Changed by the owner on 2026-12-08: owners and editors can add companies, not only the client owner. Approved with that change.
- Assumed by me and accepted by the owner ("otherwise ok"): admins cannot read Ask Writ chats; the client owner can read the admin access log of their client; the person who created the oldest company is the client owner of the existing client.
