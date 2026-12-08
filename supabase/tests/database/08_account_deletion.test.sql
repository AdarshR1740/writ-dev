-- Account deletion: request, cancel and erase. Spec: docs/specs/account-deletion.md criteria 4-18.
-- Not covered here: piece_events name scrub (needs a piece fixture) and the web screens.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(27);

-- People: Olive owns A. Eddie is an editor in A. Mia and Nora are members of A.
-- Carol is in A and B (Zed owns B). Pat is a member of A used for the forced failure.
insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000000a1', 'olive@example.com'),
  ('0e000000-0000-4000-8000-0000000000e1', 'eddie@example.com'),
  ('0b000000-0000-4000-8000-0000000000b1', 'mia@example.com'),
  ('0d000000-0000-4000-8000-0000000000d1', 'nora@example.com'),
  ('0f000000-0000-4000-8000-0000000000f1', 'carol@example.com'),
  ('0c000000-0000-4000-8000-0000000000c1', 'zed@example.com'),
  ('09000000-0000-4000-8000-000000000091', 'pat@example.com'),
  ('08000000-0000-4000-8000-000000000081', 'outsider@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', '0a000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', '0c000000-0000-4000-8000-0000000000c1', 'c1000000-0000-4000-8000-0000000000c1'),
  ('dddddddd-0000-4000-8000-00000000000d', 'Made by Mia', '0b000000-0000-4000-8000-0000000000b1', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0a000000-0000-4000-8000-0000000000a1', 'owner'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0e000000-0000-4000-8000-0000000000e1', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0b000000-0000-4000-8000-0000000000b1', 'member'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0d000000-0000-4000-8000-0000000000d1', 'member'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0f000000-0000-4000-8000-0000000000f1', 'member'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '09000000-0000-4000-8000-000000000091', 'member'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', '0c000000-0000-4000-8000-0000000000c1', 'owner'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', '0f000000-0000-4000-8000-0000000000f1', 'member');
-- Everyone but the outsider is in the client. Olive is the client owner (set after the memberships, so no extra owner rows appear).
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'member'
  where id in ('0e000000-0000-4000-8000-0000000000e1', '0b000000-0000-4000-8000-0000000000b1', '0d000000-0000-4000-8000-0000000000d1',
               '0f000000-0000-4000-8000-0000000000f1', '0c000000-0000-4000-8000-0000000000c1', '09000000-0000-4000-8000-000000000091');
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'owner'
  where id = '0a000000-0000-4000-8000-0000000000a1';
insert into public.ask_messages (company_id, user_id, role, content) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0b000000-0000-4000-8000-0000000000b1', 'user', 'a private question');
insert into public.usage_events (company_id, user_id, task, task_type, provider, model, cost_usd) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0b000000-0000-4000-8000-0000000000b1', 't', 'write', 'anthropic', 'm', 0.5);
insert into public.invitations (company_id, email, role, invited_by) values
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'mia@example.com', 'member', '0c000000-0000-4000-8000-0000000000c1');

-- 28. A person who is not the client owner cannot request: nothing changes.
select set_config('request.jwt.claims', '{"sub":"0e000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.request_account_deletion('0b000000-0000-4000-8000-0000000000b1') $$,
  'P0001', 'Only a client owner can delete accounts.', 'an editor cannot request a deletion');
select throws_ok(
  $$ select public.cancel_account_deletion('0b000000-0000-4000-8000-0000000000b1') $$,
  'P0001', 'Only a client owner can delete accounts.', 'an editor cannot cancel a deletion');
reset role;
select is((select erase_after from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1'), null::timestamptz,
  'a refused request changes nothing');

-- Olive (client owner)
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

-- 29. A person outside the client, and an unknown id, get the same answer.
select throws_ok(
  $$ select public.request_account_deletion('08000000-0000-4000-8000-000000000081') $$,
  'P0001', 'Person not found.', 'a person outside the client is not found');
select throws_ok(
  $$ select public.request_account_deletion('99999999-0000-4000-8000-000000000099') $$,
  'P0001', 'Person not found.', 'an unknown id is not found');
-- 30. The client owner cannot be deleted, not even by herself.
select throws_ok(
  $$ select public.request_account_deletion('0a000000-0000-4000-8000-0000000000a1') $$,
  'P0001', 'The client owner cannot be deleted. Ask Writ to close the client.', 'the client owner cannot be deleted');

-- 5, 8. A normal request.
select ok(public.request_account_deletion('0b000000-0000-4000-8000-0000000000b1') > now() + interval '29 days',
  'a request returns an erase date about 30 days away');
reset role;
select ok((select erase_after from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1') > now() + interval '29 days'
      and (select deletion_requested_at from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1') is not null,
  'the profile is marked');
select ok((select banned_until from auth.users where id = '0b000000-0000-4000-8000-0000000000b1') > now() + interval '50 years',
  'sign-in is blocked');
select is((select count(*) from public.account_deletion_audit
            where action = 'requested' and target = '0b000000-0000-4000-8000-0000000000b1'
              and requester = '0a000000-0000-4000-8000-0000000000a1'
              and client_id = 'c1000000-0000-4000-8000-0000000000c1')::int, 1, 'an audit row is written, with the client');

-- 9. A second request changes nothing.
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select is(public.request_account_deletion('0b000000-0000-4000-8000-0000000000b1'),
  (select erase_after from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1'),
  'a second request returns the same erase date');
reset role;
select is((select count(*) from public.account_deletion_audit where action = 'requested' and target = '0b000000-0000-4000-8000-0000000000b1')::int, 1,
  'a second request writes no second audit row');

-- 11. Cancel puts everything back.
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select public.cancel_account_deletion('0b000000-0000-4000-8000-0000000000b1');
reset role;
select ok((select erase_after is null and deletion_requested_at is null from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1')
      and (select banned_until is null from auth.users where id = '0b000000-0000-4000-8000-0000000000b1')
      and exists (select 1 from public.account_deletion_audit where action = 'cancelled' and target = '0b000000-0000-4000-8000-0000000000b1'),
  'cancel clears the dates, the ban, and writes an audit row');

-- Request Mia, Nora and Pat again, then make them due.
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select public.request_account_deletion('0b000000-0000-4000-8000-0000000000b1');
select public.request_account_deletion('0d000000-0000-4000-8000-0000000000d1');
select public.request_account_deletion('09000000-0000-4000-8000-000000000091');
reset role;
update public.profiles set erase_after = now() - interval '1 day'
  where id in ('0b000000-0000-4000-8000-0000000000b1', '0d000000-0000-4000-8000-0000000000d1', '09000000-0000-4000-8000-000000000091');

-- 15. A failure for one person rolls back that person only. Pat's membership delete is forced to fail.
create function public.test_fail_for_pat() returns trigger language plpgsql as $$
begin
  if old.user_id = '09000000-0000-4000-8000-000000000091' then raise exception 'forced failure'; end if;
  return old;
end;
$$;
create trigger fail_for_pat before delete on public.memberships for each row execute function public.test_fail_for_pat();

-- 13, 16. Run the erase.
select is(public.erase_due_accounts(), 2, 'the run erases the two accounts that can be erased');
select ok((select erased_at is null and erase_after is not null from public.profiles where id = '09000000-0000-4000-8000-000000000091')
      and (select banned_until > now() from auth.users where id = '09000000-0000-4000-8000-000000000091')
      and exists (select 1 from public.memberships where user_id = '09000000-0000-4000-8000-000000000091'),
  'a failed erase rolls back: the person stays locked and unchanged');
drop trigger fail_for_pat on public.memberships;

select ok((select email = 'deleted-0b000000-0000-4000-8000-0000000000b1@deleted.invalid'
              and display_name ~ '^Deleted user [0-9]+$' and erased_at is not null
         from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1'),
  'the profile shows a placeholder email and "Deleted user N"');
select isnt((select display_name from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1'),
            (select display_name from public.profiles where id = '0d000000-0000-4000-8000-0000000000d1'),
  'two people erased in one run get different numbers');
select is((select count(*) from public.account_deletion_audit
            where action = 'erased' and client_id = 'c1000000-0000-4000-8000-0000000000c1')::int, 2,
  'the erase audit rows keep the client, although the erased people left it');
select ok((select email = 'deleted-0b000000-0000-4000-8000-0000000000b1@deleted.invalid'
              and raw_user_meta_data = '{}'::jsonb and encrypted_password = ''
         from auth.users where id = '0b000000-0000-4000-8000-0000000000b1'),
  'the sign-in record is scrubbed');
select is((select count(*) from public.memberships where user_id = '0b000000-0000-4000-8000-0000000000b1')::int
        + (select count(*) from public.ask_messages where user_id = '0b000000-0000-4000-8000-0000000000b1')::int
        + (select count(*) from public.invitations where email = 'mia@example.com')::int
        + (select count(*) from public.usage_events where user_id = '0b000000-0000-4000-8000-0000000000b1')::int, 0,
  'memberships, Ask Writ chats, invitations to her email and usage links are gone');
select is((select count(*) from public.usage_events where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id is null)::int, 1,
  'the usage row stays, with no person');
select is((select created_by from public.companies where id = 'dddddddd-0000-4000-8000-00000000000d'), '0b000000-0000-4000-8000-0000000000b1'::uuid,
  'rows she made stay and point to the anonymized profile');

-- 17. No trace of the old email or name in the named places.
select is(
  (select count(*) from public.profiles where email ilike '%mia@example.com%' or display_name ilike 'mia')::int
  + (select count(*) from public.invitations where email ilike '%mia@example.com%')::int
  + (select count(*) from public.ask_messages where content ilike '%mia@example.com%')::int
  + (select count(*) from auth.users where email ilike '%mia@example.com%' or raw_user_meta_data::text ilike '%mia%')::int
  + (select count(*) from auth.identities where identity_data::text ilike '%mia@example.com%')::int, 0,
  'the old email and name are found nowhere in the named tables');

-- 16. The run is safe to repeat.
-- The failed person (Pat) is retried by the next run, now that the forced failure is gone. Erased people are skipped.
select is(public.erase_due_accounts(), 1, 'the next run retries the failed account and skips the erased ones');
select is(public.erase_due_accounts(), 0, 'a run after that erases nobody');

-- 12, 29. Cancel after erase is refused. An erased person has left the client, so the answer is the same as for a stranger.
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.cancel_account_deletion('0b000000-0000-4000-8000-0000000000b1') $$,
  'P0001', 'Person not found.', 'cancel after erase is refused, without saying the person existed');
reset role;

-- 14. Every column that points to a profile has a decision. A new one fails here until decided.
select is(
  (select coalesce(array_agg(distinct (cl.relname || '.' || a.attname)::text order by (cl.relname || '.' || a.attname)::text), '{}')
     from pg_constraint c
     join pg_class cl on cl.oid = c.conrelid
     join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public'
     join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass
      and a.attname not in ('created_by', 'updated_by', 'decided_by', 'confirmed_by', 'reviewed_by', 'signed_off_by', 'actor', 'invited_by')
      and (cl.relname || '.' || a.attname) not in ('memberships.user_id', 'ask_messages.user_id', 'usage_events.user_id', 'edit_locks.holder_user', 'platform_admins.user_id')),
  '{}'::text[],
  'every column that points to a profile is kept as anonymized or deleted/nulled by the erase');

select * from finish();
rollback;
