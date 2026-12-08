-- Client accounts, part 2: client invites, who may make a company, one client per person.
-- Spec: docs/specs/client-accounts.md criteria 5-12, 16-19.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(40);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000001', 'olive@example.com', now()),
  ('00000000-0000-4000-8000-000000000002', 'admin@example.com', now()),
  ('00000000-0000-4000-8000-000000000003', 'pat@example.com', now()),
  ('00000000-0000-4000-8000-000000000004', 'ned@example.com', null),
  ('00000000-0000-4000-8000-000000000005', 'quin@example.com', now()),
  ('00000000-0000-4000-8000-000000000006', 'zed@example.com', now()),
  ('00000000-0000-4000-8000-000000000007', 'eddie@example.com', now()),
  ('00000000-0000-4000-8000-000000000008', 'mia@example.com', now()),
  ('00000000-0000-4000-8000-000000000009', 'ivy@example.com', now()),
  ('00000000-0000-4000-8000-00000000000a', 'zoe@example.com', now());

-- Client X: Olive owns it, Eddie (editor of A) and Mia (member of A) belong to it.
-- Client Y: Zed owns it, Ivy belongs to it. Admin, Pat, Ned, Quin and Zoe have no client.
insert into public.clients (id, name) values
  ('c1000000-0000-4000-8000-0000000000c1', 'Client X'),
  ('c2000000-0000-4000-8000-0000000000c2', 'Client Y');
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'owner'
  where id = '00000000-0000-4000-8000-000000000001';
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'member'
  where id in ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000008');
update public.profiles set client_id = 'c2000000-0000-4000-8000-0000000000c2', client_role = 'owner'
  where id = '00000000-0000-4000-8000-000000000006';
update public.profiles set client_id = 'c2000000-0000-4000-8000-0000000000c2', client_role = 'member'
  where id = '00000000-0000-4000-8000-000000000009';
insert into public.platform_admins (user_id) values ('00000000-0000-4000-8000-000000000002');

insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', '00000000-0000-4000-8000-000000000007', 'c1000000-0000-4000-8000-0000000000c1'),
  ('a2a2a2a2-0000-4000-8000-0000000000a2', 'Company A2', '00000000-0000-4000-8000-000000000007', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000007', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000008', 'member');

-- Company invites: Ivy (client Y) and Zoe (no client) to A, Eddie to A2.
insert into public.invitations (company_id, email, role, invited_by, token) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'ivy@example.com', 'member', '00000000-0000-4000-8000-000000000007', 'a1000000-1111-4000-8000-000000000001'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'zoe@example.com', 'member', '00000000-0000-4000-8000-000000000007', 'a1000000-1111-4000-8000-000000000002'),
  ('a2a2a2a2-0000-4000-8000-0000000000a2', 'eddie@example.com', 'member', '00000000-0000-4000-8000-000000000007', 'a1000000-1111-4000-8000-000000000003'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'ned@example.com', 'member', '00000000-0000-4000-8000-000000000007', 'a1000000-1111-4000-8000-000000000004');

-- Client invites with fixed tokens.
insert into public.client_invitations (client_name, email, token, accepted_at, expires_at) values
  ('Used Co', 'pat@example.com', 'c1000000-2222-4000-8000-000000000001', now(), now() + interval '14 days'),
  ('Late Co', 'pat@example.com', 'c1000000-2222-4000-8000-000000000002', null, now() - interval '1 day'),
  ('Other Co', 'other@example.com', 'c1000000-2222-4000-8000-000000000003', null, now() + interval '14 days'),
  ('Ned Co', 'ned@example.com', 'c1000000-2222-4000-8000-000000000004', null, now() + interval '14 days'),
  ('Zed Co', 'zed@example.com', 'c1000000-2222-4000-8000-000000000005', null, now() + interval '14 days'),
  ('Quin Co', 'quin@example.com', 'c1000000-2222-4000-8000-000000000006', null, now() + interval '14 days'),
  ('Acme', 'pat@example.com', 'c1000000-2222-4000-8000-000000000007', null, now() + interval '14 days');

-- Eddie (editor of A, member of client X)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
-- 5. Only a platform admin makes a client invite.
select throws_ok(
  $$ select public.create_client_invitation('Sneaky', 'new-client@example.com') $$,
  'P0001', 'Only a platform admin can invite a client.', 'a person who is not a platform admin cannot invite a client');
-- 20. Nobody writes the admin list through the API.
select throws_ok(
  $$ insert into public.platform_admins (user_id) values ('00000000-0000-4000-8000-000000000007') $$,
  '42501', null, 'a person cannot make themselves a platform admin');
-- 16. Eddie is an editor of A, so he can make a company; he becomes its owner.
select lives_ok($$ select public.create_company('Eddie Co') $$, 'an editor can add a company');
-- 16. Roles are per company: owner of Eddie Co, not owner of A.
select ok(public.is_owner((select id from public.companies where name = 'Eddie Co')), 'Eddie is owner of the company he made');
select ok(not public.is_owner('aaaaaaaa-0000-4000-8000-00000000000a'), 'Eddie is not owner of Company A');
reset role;
select is((select count(*) from public.client_invitations where email = 'new-client@example.com'), 0::bigint,
  'a refused client invite makes no row');
select is(
  (select role from public.memberships m join public.companies c on c.id = m.company_id
   where c.name = 'Eddie Co' and m.user_id = '00000000-0000-4000-8000-000000000007'),
  'owner', 'the creator is the owner of the new company');
select is(
  (select role from public.memberships m join public.companies c on c.id = m.company_id
   where c.name = 'Eddie Co' and m.user_id = '00000000-0000-4000-8000-000000000001'),
  'owner', 'the client owner is an owner of the new company too');
select is(
  (select array_agg(role order by role) from public.memberships where user_id = '00000000-0000-4000-8000-000000000007'),
  array['editor', 'owner'], 'one person has different roles in different companies');

-- Mia (member only) cannot make a company.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ select public.create_company('Mia Co') $$,
  'P0001', 'Only an owner or editor can add companies.', 'a member cannot add a company');
reset role;

-- The platform admin makes a client invite.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.create_client_invitation('Acme Co', 'New-Client@Example.com') $$,
  'a platform admin can make a client invite');
select throws_ok($$ select public.create_client_invitation('   ', 'x@example.com') $$,
  'P0001', 'Enter a client name of 1 to 120 characters.', 'an empty client name is refused');
select throws_ok($$ select public.create_client_invitation('Acme Co', 'not-an-email') $$,
  'P0001', 'Enter a valid email address.', 'a bad email is refused');
reset role;
select is((select email || '|' || client_name from public.client_invitations where email = 'new-client@example.com'),
  'new-client@example.com|Acme Co', 'the invite holds the client name and a lower case email');
select is((select expires_at - created_at from public.client_invitations where email = 'new-client@example.com'),
  interval '14 days', 'the invite expires after 14 days');

-- Pat (no client) tries bad invites.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.accept_client_invitation('deadbeef-0000-4000-8000-000000000000') $$,
  'P0001', 'This invitation was not found.', 'an unknown invite is refused');
select throws_ok($$ select public.accept_client_invitation('c1000000-2222-4000-8000-000000000001') $$,
  'P0001', 'This invitation was already used.', 'a used invite is refused');
select throws_ok($$ select public.accept_client_invitation('c1000000-2222-4000-8000-000000000002') $$,
  'P0001', 'This invitation has expired.', 'an expired invite is refused');
select throws_ok($$ select public.accept_client_invitation('c1000000-2222-4000-8000-000000000003') $$,
  'P0001', 'This invitation is for a different email.', 'an invite for another email is refused');
reset role;

-- Ned has not confirmed his email.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.accept_client_invitation('c1000000-2222-4000-8000-000000000004') $$,
  'P0001', 'Confirm your email first, then open the link again.', 'an unconfirmed email cannot accept a client invite');
select throws_ok($$ select public.accept_invitation('a1000000-1111-4000-8000-000000000004') $$,
  'P0001', 'Confirm your email first, then open the link again.', 'an unconfirmed email cannot accept a company invite');
reset role;

-- Zed already belongs to client Y.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.accept_client_invitation('c1000000-2222-4000-8000-000000000005') $$,
  'P0001', 'This email already belongs to a client. Sign in with a different email.', 'a person in a client cannot accept a client invite');
reset role;
select ok(
  (select client_id = 'c2000000-0000-4000-8000-0000000000c2' and client_role = 'owner' from public.profiles where id = '00000000-0000-4000-8000-000000000006')
  and (select count(*) from public.clients where name = 'Zed Co') = 0
  and (select accepted_at is null from public.client_invitations where token = 'c1000000-2222-4000-8000-000000000005'),
  'the refused invite changes nothing');

-- A forced failure while making the client: nothing is made, the invite stays open.
create function public.test_force_fail() returns trigger language plpgsql as $f$
begin raise exception 'forced'; end;
$f$;
create trigger test_force before insert on public.clients for each row execute function public.test_force_fail();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.accept_client_invitation('c1000000-2222-4000-8000-000000000006') $$,
  'P0001', 'forced', 'a failure while making the client makes nothing');
reset role;
drop trigger test_force on public.clients;
select ok(
  (select client_id is null from public.profiles where id = '00000000-0000-4000-8000-000000000005')
  and (select accepted_at is null from public.client_invitations where token = 'c1000000-2222-4000-8000-000000000006'),
  'after the failure the person has no client and the invite is still open');

-- Quin cannot claim an invited address by editing the email on her profile.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ update public.profiles set email = 'pat@example.com' where id = '00000000-0000-4000-8000-000000000005' $$,
  'P0001', 'Your email cannot be changed here.', 'a person cannot change the email on their profile');
reset role;

-- Pat accepts a good invite and becomes a client owner.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.accept_client_invitation('c1000000-2222-4000-8000-000000000007') $$,
  'a person with a good invite can accept it');
reset role;
select is((select client_role from public.profiles where id = '00000000-0000-4000-8000-000000000003'), 'owner',
  'the person who accepts is the client owner');
select is((select c.name from public.clients c join public.profiles p on p.client_id = c.id where p.id = '00000000-0000-4000-8000-000000000003'),
  'Acme', 'the client has the name on the invite');
select ok(
  (select accepted_at is not null and client_id = (select client_id from public.profiles where id = '00000000-0000-4000-8000-000000000003')
   from public.client_invitations where token = 'c1000000-2222-4000-8000-000000000007'),
  'the invite is marked used and points to the client');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.accept_client_invitation('c1000000-2222-4000-8000-000000000007') $$,
  'P0001', 'This invitation was already used.', 'an invite works once');
reset role;

-- Company invites: one client per person.
-- Ivy is in client Y, so she cannot join a company of client X.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000009","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.accept_invitation('a1000000-1111-4000-8000-000000000001') $$,
  'P0001', 'This email already belongs to a client. Sign in with a different email.', 'a person of another client cannot accept a company invite');
reset role;
select is((select count(*) from public.memberships where user_id = '00000000-0000-4000-8000-000000000009'), 0::bigint,
  'the refused invite adds no membership');
-- Zoe has no client, so she joins the client of the company.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.accept_invitation('a1000000-1111-4000-8000-000000000002') $$,
  'a person with no client can accept a company invite');
reset role;
select ok(
  (select client_id = 'c1000000-0000-4000-8000-0000000000c1' and client_role = 'member' from public.profiles where id = '00000000-0000-4000-8000-00000000000a'),
  'she joins the client of the company as a member');
select is((select role from public.memberships where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '00000000-0000-4000-8000-00000000000a'),
  'member', 'she has the role on the invite');
-- Eddie is in client X and joins a second company of X; his other role stays.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.accept_invitation('a1000000-1111-4000-8000-000000000003') $$,
  'a person of the client can join a second company');
reset role;
select is((select role from public.memberships where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and user_id = '00000000-0000-4000-8000-000000000007'),
  'editor', 'the first role stays');
select is((select role from public.memberships where company_id = 'a2a2a2a2-0000-4000-8000-0000000000a2' and user_id = '00000000-0000-4000-8000-000000000007'),
  'member', 'the second role is the one on the invite');

-- A membership of a person in client Y in a company of client X is refused, whoever inserts it.
select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ insert into public.memberships (company_id, user_id, role)
     values ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000009', 'member') $$,
  'P0001', 'This email already belongs to a client. Sign in with a different email.', 'a membership never crosses clients');

select * from finish();
rollback;
