-- Client accounts: an erase removes admin rights and the client link, and scrubs invitation addresses.
-- Spec: docs/specs/client-accounts.md criterion 17.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(3);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'adm@example.com'),
  ('00000000-0000-4000-8000-0000000000a2', 'mem@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Client X');
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'member'
  where id = '00000000-0000-4000-8000-0000000000a2';
insert into public.platform_admins (user_id) values ('00000000-0000-4000-8000-0000000000a1');
insert into public.client_invitations (client_name, email) values ('Invite for Mem', 'mem@example.com');

-- The erase job has no signed-in person.
select set_config('request.jwt.claims', '', true);

update public.profiles set erased_at = now() where id = '00000000-0000-4000-8000-0000000000a1';
select is((select count(*) from public.platform_admins where user_id = '00000000-0000-4000-8000-0000000000a1'), 0::bigint,
  'an erased person is no longer a platform admin');

update public.profiles set erased_at = now() where id = '00000000-0000-4000-8000-0000000000a2';
select ok(
  (select client_id is null and client_role is null from public.profiles where id = '00000000-0000-4000-8000-0000000000a2'),
  'an erased person leaves the client');
select is((select email from public.client_invitations where client_name = 'Invite for Mem'), 'erased',
  'the address is replaced in client invitations');

select * from finish();
rollback;
