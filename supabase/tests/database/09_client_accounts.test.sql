-- Client accounts, part 1: every company has a client, one client per person, client isolation,
-- the client owner is an owner of every company and cannot be removed.
-- Spec: docs/specs/client-accounts.md criteria 1-4, 13, 14.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(22);

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000000a1', 'olive@example.com'),
  ('0e000000-0000-4000-8000-0000000000e1', 'eddie@example.com'),
  ('0b000000-0000-4000-8000-0000000000b1', 'mia@example.com'),
  ('0c000000-0000-4000-8000-0000000000c1', 'zed@example.com'),
  ('0d000000-0000-4000-8000-0000000000d1', 'nia@example.com');

-- Client X: Olive owns it, Eddie and Mia are members. Client Y: Zed owns it. Nia has no client.
insert into public.clients (id, name) values
  ('c1000000-0000-4000-8000-0000000000c1', 'Client X'),
  ('c2000000-0000-4000-8000-0000000000c2', 'Client Y');
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'owner'
  where id = '0a000000-0000-4000-8000-0000000000a1';
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'member'
  where id in ('0e000000-0000-4000-8000-0000000000e1', '0b000000-0000-4000-8000-0000000000b1');
update public.profiles set client_id = 'c2000000-0000-4000-8000-0000000000c2', client_role = 'owner'
  where id = '0c000000-0000-4000-8000-0000000000c1';

insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', '0e000000-0000-4000-8000-0000000000e1', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', '0c000000-0000-4000-8000-0000000000c1', 'c2000000-0000-4000-8000-0000000000c2');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0e000000-0000-4000-8000-0000000000e1', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0b000000-0000-4000-8000-0000000000b1', 'member');
insert into public.client_invitations (client_name, email, created_by)
  values ('Secret client', 'someone@example.com', null);

-- 1. A company cannot be made without a client (criterion 1).
select throws_ok(
  $$ insert into public.companies (name, created_by) values ('No client', '0e000000-0000-4000-8000-0000000000e1') $$,
  '23502', null, 'a company cannot be made without a client');

-- 13. The client owner became an owner of the company someone else made.
select is(
  (select role from public.memberships where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1'),
  'owner', 'the client owner is an owner of every company in the client');

-- 3. A client has one client owner. A client and a client role go together.
select throws_ok(
  $$ update public.profiles set client_role = 'owner' where id = '0e000000-0000-4000-8000-0000000000e1' $$,
  '23505', null, 'a client has only one client owner');
select throws_ok(
  $$ update public.profiles set client_role = null where id = '0b000000-0000-4000-8000-0000000000b1' $$,
  '23514', null, 'a client and a client role go together');

-- Mia (member of X)
select set_config('request.jwt.claims', '{"sub":"0b000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
-- 2. A person cannot change their own client.
select throws_ok(
  $$ update public.profiles set client_id = 'c2000000-0000-4000-8000-0000000000c2' where id = '0b000000-0000-4000-8000-0000000000b1' $$,
  'P0001', 'Client settings cannot be changed here.', 'a person cannot move themselves to another client');
select lives_ok(
  $$ update public.profiles set display_name = 'Mia M' where id = '0b000000-0000-4000-8000-0000000000b1' $$,
  'a person can still change their own name');
-- 4. Isolation
select is((select count(*) from public.clients), 1::bigint, 'a person sees only their own client row');
select is((select count(*) from public.client_invitations), 0::bigint, 'nobody reads client invitations through the API');
reset role;

-- Eddie (editor of A) cannot move the company to another client.
select set_config('request.jwt.claims', '{"sub":"0e000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ update public.companies set client_id = 'c2000000-0000-4000-8000-0000000000c2' where id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$,
  'P0001', 'A company cannot move to another client.', 'an editor cannot move a company to another client');
reset role;

-- Zed (owner of Y) sees nothing of X
select set_config('request.jwt.claims', '{"sub":"0c000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.companies where id = 'aaaaaaaa-0000-4000-8000-00000000000a'), 0::bigint,
  'client Y sees no company of client X');
select is((select count(*) from public.clients where id = 'c1000000-0000-4000-8000-0000000000c1'), 0::bigint,
  'client Y does not see the client row of X');
select is((select count(*) from public.profiles where client_id = 'c1000000-0000-4000-8000-0000000000c1'), 0::bigint,
  'client Y sees no person of client X');
reset role;

-- Olive (client owner of X)
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
-- 3. The client owner cannot be removed or demoted.
select throws_ok(
  $$ update public.profiles set client_role = 'member' where id = '0a000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'The client owner cannot be removed.', 'the client owner cannot demote themselves');
-- 14. Nor leave a company of the client.
select throws_ok(
  $$ delete from public.memberships where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'The client owner cannot be removed.', 'the client owner cannot leave a company of the client');
reset role;

-- Eddie (editor of A)
select set_config('request.jwt.claims', '{"sub":"0e000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
-- 14. An editor cannot remove or demote the client owner.
select throws_ok(
  $$ delete from public.memberships where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'The client owner cannot be removed.', 'an editor cannot remove the client owner from a company');
select throws_ok(
  $$ update public.memberships set role = 'member' where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'The client owner cannot be removed.', 'an editor cannot demote the client owner in a company');
-- 13. A company made by Eddie: Eddie is its editor, the client owner is added as owner.
select lives_ok($$ select public.create_company('Eddie Co') $$, 'a person of the client can make a company');
reset role;
select is(
  (select m.role from public.memberships m join public.companies c on c.id = m.company_id
   where c.name = 'Eddie Co' and m.user_id = '0a000000-0000-4000-8000-0000000000a1'),
  'owner', 'the client owner is added as owner of a company someone else made');
select is(
  (select m.role from public.memberships m join public.companies c on c.id = m.company_id
   where c.name = 'Eddie Co' and m.user_id = '0e000000-0000-4000-8000-0000000000e1'),
  'editor', 'the creator keeps their role in the new company');

-- Nia has no client: she cannot make a company.
select set_config('request.jwt.claims', '{"sub":"0d000000-0000-4000-8000-0000000000d1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.create_company('Nope') $$,
  'P0001', 'You need an invitation to use Writ. Ask your team''s owner or Writ for a link.',
  'a person with no client cannot make a company');
reset role;

-- Olive makes a company: one row, role owner.
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.create_company('Olive Co') $$, 'the client owner can make a company');
reset role;
select is(
  (select array_agg(m.role) from public.memberships m join public.companies c on c.id = m.company_id
   where c.name = 'Olive Co' and m.user_id = '0a000000-0000-4000-8000-0000000000a1'),
  array['owner'], 'the client owner has exactly one row, as owner, in a company they made');

select * from finish();
rollback;
