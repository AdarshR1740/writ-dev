-- Account deletion tables: audit rows have no personal data and are owner-readable only;
-- people cannot change their own deletion dates. Spec: docs/specs/account-deletion.md criteria 23, 24.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(7);

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000000a1', 'olive@example.com'),
  ('0e000000-0000-4000-8000-0000000000e1', 'eddie@example.com'),
  ('0c000000-0000-4000-8000-0000000000c1', 'zed@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', '0a000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', '0c000000-0000-4000-8000-0000000000c1', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0a000000-0000-4000-8000-0000000000a1', 'owner'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0e000000-0000-4000-8000-0000000000e1', 'editor'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', '0c000000-0000-4000-8000-0000000000c1', 'owner');
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'owner'
  where id = '0a000000-0000-4000-8000-0000000000a1';
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'member'
  where id in ('0e000000-0000-4000-8000-0000000000e1', '0c000000-0000-4000-8000-0000000000c1');
insert into public.clients (id, name) values ('c2000000-0000-4000-8000-0000000000c2', 'Other client');
insert into public.account_deletion_audit (action, requester, target, company_ids, client_id) values
  ('requested', '0a000000-0000-4000-8000-0000000000a1', '0e000000-0000-4000-8000-0000000000e1',
   array['aaaaaaaa-0000-4000-8000-00000000000a']::uuid[], 'c1000000-0000-4000-8000-0000000000c1');

-- 23. The audit table has no column that could hold an email or a name.
select is(
  (select array_agg(column_name::text order by column_name)
     from information_schema.columns
    where table_schema = 'public' and table_name = 'account_deletion_audit'),
  array['action', 'client_id', 'company_ids', 'created_at', 'id', 'requester', 'target']::text[],
  'audit rows hold ids, an action and a time only');

-- 32. The client owner reads the row of their client.
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.account_deletion_audit)::int, 1, 'the client owner reads the audit row');
reset role;

-- An editor of the company does not.
select set_config('request.jwt.claims', '{"sub":"0e000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.account_deletion_audit)::int, 0, 'an editor does not read the audit row');
reset role;

-- A company owner who is not the client owner does not (Zed owns company B, but is a client member).
select set_config('request.jwt.claims', '{"sub":"0c000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.account_deletion_audit)::int, 0, 'a company owner who is not the client owner does not read it');
select throws_ok(
  $$ insert into public.account_deletion_audit (action, target) values ('requested', '0c000000-0000-4000-8000-0000000000c1') $$,
  '42501', null, 'nobody writes audit rows through the API');

-- A person cannot change their own deletion dates.
select throws_ok(
  $$ update public.profiles set erase_after = now() where id = '0c000000-0000-4000-8000-0000000000c1' $$,
  'P0001', 'Only a client owner can delete accounts.', 'a person cannot change their own deletion dates');
reset role;

-- The owner of another client does not read it either.
update public.profiles set client_id = 'c2000000-0000-4000-8000-0000000000c2', client_role = 'owner'
  where id = '0c000000-0000-4000-8000-0000000000c1';
select set_config('request.jwt.claims', '{"sub":"0c000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.account_deletion_audit)::int, 0, 'the owner of another client does not read it');
reset role;

select * from finish();
rollback;
