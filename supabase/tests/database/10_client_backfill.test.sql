-- Client accounts: the backfill puts existing companies into one client.
-- Spec: docs/specs/client-accounts.md criteria 34-36.
-- The migration has already run on this database, so the test rebuilds the old shape (no clients)
-- inside the transaction and calls the backfill function.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(11);

-- The old shape: companies and people with no client. (Seed data, if any, is reset too.)
alter table public.companies alter column client_id drop not null;
update public.companies set client_id = null;
update public.profiles set client_id = null, client_role = null;
delete from public.client_invitations;
delete from public.clients;

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000000a1', 'pam@example.com'),
  ('0e000000-0000-4000-8000-0000000000e1', 'ed@example.com'),
  ('0b000000-0000-4000-8000-0000000000b1', 'mo@example.com');
-- Old Co is the oldest company. Pam made it. Ed is an editor of both. Mo is a member of New Co.
insert into public.companies (id, name, created_by, created_at, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Old Co', '0a000000-0000-4000-8000-0000000000a1', '2019-01-01', null),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'New Co', '0e000000-0000-4000-8000-0000000000e1', '2019-06-01', null);
insert into public.memberships (company_id, user_id, role, created_at) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0a000000-0000-4000-8000-0000000000a1', 'editor', '2019-01-02'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0e000000-0000-4000-8000-0000000000e1', 'editor', '2019-01-03'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', '0e000000-0000-4000-8000-0000000000e1', 'editor', '2019-06-02'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', '0b000000-0000-4000-8000-0000000000b1', 'member', '2019-06-03');

select public.backfill_client_accounts();

-- 34. One client, named after the oldest company. Its creator is the client owner.
select is((select count(*) from public.clients), 1::bigint, 'the backfill makes one client');
select is((select name from public.clients), 'Old Co', 'the client is named after the oldest company');
select is((select client_role from public.profiles where id = '0a000000-0000-4000-8000-0000000000a1'), 'owner',
  'the creator of the oldest company is the client owner');
select is((select count(*) from public.profiles where client_id is null and erased_at is null), 0::bigint,
  'every person who is not erased is in the client');
select is((select client_role from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1'), 'member',
  'other people are client members');
select is((select count(*) from public.companies where client_id is null), 0::bigint, 'every company has a client');
select is(
  (select count(*) from public.memberships
   where user_id = '0a000000-0000-4000-8000-0000000000a1' and role = 'owner'
     and company_id in ('aaaaaaaa-0000-4000-8000-00000000000a', 'bbbbbbbb-0000-4000-8000-00000000000b')),
  2::bigint, 'the client owner is an owner of every company');
select is(
  (select role from public.memberships where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0e000000-0000-4000-8000-0000000000e1'),
  'editor', 'other roles stay as they were');

-- 35 and 36. With no company lacking a client, a second run makes nothing.
select public.backfill_client_accounts();
select is((select count(*) from public.clients), 1::bigint, 'a second run makes nothing');

-- 34, fallback. Pam is erased: the earliest editor or owner of the oldest company (Ed) is the owner.
update public.companies set client_id = null;
update public.profiles set client_id = null, client_role = null;
delete from public.clients;
update public.profiles set erased_at = now() where id = '0a000000-0000-4000-8000-0000000000a1';
select public.backfill_client_accounts();
select is((select client_role from public.profiles where id = '0e000000-0000-4000-8000-0000000000e1'), 'owner',
  'with the creator erased, the earliest editor becomes the client owner');

-- 34, no usable owner: the backfill stops with an error.
update public.companies set client_id = null;
update public.profiles set client_id = null, client_role = null;
delete from public.clients;
update public.profiles set erased_at = now() where id = '0e000000-0000-4000-8000-0000000000e1';
select throws_ok($$ select public.backfill_client_accounts() $$, 'P0001', null,
  'with no usable creator, editor or owner, the backfill stops');

select * from finish();
rollback;
