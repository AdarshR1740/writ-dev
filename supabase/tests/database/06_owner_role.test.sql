-- Owner role: does everything an editor can; only owners make, remove or demote owners;
-- the last owner stays. Spec: docs/specs/account-deletion.md criteria 1-3.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(13);

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000000a1', 'olive@example.com'),
  ('0e000000-0000-4000-8000-0000000000e1', 'eddie@example.com'),
  ('0b000000-0000-4000-8000-0000000000b1', 'mia@example.com'),
  ('0c000000-0000-4000-8000-0000000000c1', 'zed@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', '0a000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', '0c000000-0000-4000-8000-0000000000c1', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0a000000-0000-4000-8000-0000000000a1', 'owner'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0e000000-0000-4000-8000-0000000000e1', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '0b000000-0000-4000-8000-0000000000b1', 'member'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', '0c000000-0000-4000-8000-0000000000c1', 'editor');

-- 1. The role is accepted (the inserts above used it). Invitations accept it too.
select lives_ok(
  $$ insert into public.invitations (company_id, email, role, invited_by)
     values ('aaaaaaaa-0000-4000-8000-00000000000a', 'new@example.com', 'owner', '0a000000-0000-4000-8000-0000000000a1') $$,
  'an invitation can carry the owner role');

-- Olive (owner) passes editor checks
select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select ok(public.is_editor('aaaaaaaa-0000-4000-8000-00000000000a'), 'an owner passes is_editor');
select ok(public.is_owner('aaaaaaaa-0000-4000-8000-00000000000a'), 'an owner passes is_owner');
select lives_ok(
  $$ insert into public.formats (company_id, name) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'Owner format') $$,
  'an owner can add a format (an editor-only action)');
select lives_ok(
  $$ insert into public.invitations (company_id, email, role, invited_by)
     values ('aaaaaaaa-0000-4000-8000-00000000000a', 'second-owner@example.com', 'owner', '0a000000-0000-4000-8000-0000000000a1') $$,
  'an owner can invite an owner');
select throws_ok(
  $$ update public.memberships set role = 'member'
     where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'A company needs at least one owner.', 'the last owner cannot be demoted');
select throws_ok(
  $$ delete from public.memberships
     where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'A company needs at least one owner.', 'the last owner cannot be removed');
-- An owner makes a second owner, then the first can be demoted.
update public.memberships set role = 'owner'
  where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0b000000-0000-4000-8000-0000000000b1';
select lives_ok(
  $$ update public.memberships set role = 'editor'
     where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1' $$,
  'with two owners, one can be demoted');
reset role;
-- Put Olive back as owner for the next checks (service-level update, no sign-in: clear the claim first).
select set_config('request.jwt.claims', '', true);
update public.memberships set role = 'owner'
  where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1';
update public.memberships set role = 'member'
  where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0b000000-0000-4000-8000-0000000000b1';

-- An invited owner can accept the invitation (Mia accepts the owner invite sent to her email).
insert into public.invitations (company_id, email, role, invited_by, token)
  values ('aaaaaaaa-0000-4000-8000-00000000000a', 'mia@example.com', 'owner', '0a000000-0000-4000-8000-0000000000a1',
          '11111111-1111-4111-8111-111111111111');
-- Accepting an invitation needs a confirmed sign-in email.
update auth.users set email_confirmed_at = now() where id = '0b000000-0000-4000-8000-0000000000b1';
select set_config('request.jwt.claims', '', true);
delete from public.memberships
  where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0b000000-0000-4000-8000-0000000000b1';
select set_config('request.jwt.claims', '{"sub":"0b000000-0000-4000-8000-0000000000b1","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.accept_invitation('11111111-1111-4111-8111-111111111111') $$,
  'a person invited as owner can accept and join as owner');
reset role;
select set_config('request.jwt.claims', '', true);
update public.memberships set role = 'member'
  where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0b000000-0000-4000-8000-0000000000b1';

-- Eddie (editor) cannot make or touch owners
select set_config('request.jwt.claims', '{"sub":"0e000000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ update public.memberships set role = 'owner'
     where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0e000000-0000-4000-8000-0000000000e1' $$,
  'P0001', 'Only an owner can make an owner.', 'an editor cannot promote herself to owner');
select throws_ok(
  $$ delete from public.memberships
     where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '0a000000-0000-4000-8000-0000000000a1' $$,
  'P0001', 'Only an owner can remove or change an owner.', 'an editor cannot remove an owner');
select throws_ok(
  $$ insert into public.invitations (company_id, email, role, invited_by)
     values ('aaaaaaaa-0000-4000-8000-00000000000a', 'x@example.com', 'owner', '0e000000-0000-4000-8000-0000000000e1') $$,
  'P0001', 'Only an owner can invite an owner.', 'an editor cannot invite an owner');
reset role;

-- The last editor rule still works for a company with no owner
select set_config('request.jwt.claims', '{"sub":"0c000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ delete from public.memberships
     where company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' and user_id = '0c000000-0000-4000-8000-0000000000c1' $$,
  'P0001', 'a company needs at least one editor', 'the last editor of a company with no owner is still protected');
reset role;

select * from finish();
rollback;
