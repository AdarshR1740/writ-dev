-- A client owner cannot request deletion of a platform admin in their client.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(4);

insert into auth.users (id, email) values
  ('0a000000-0000-4000-8000-0000000000a1', 'owner@example.com'),
  ('0b000000-0000-4000-8000-0000000000b1', 'admin@example.com'),
  ('0c000000-0000-4000-8000-0000000000c1', 'member@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'owner'
  where id = '0a000000-0000-4000-8000-0000000000a1';
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'member'
  where id in ('0b000000-0000-4000-8000-0000000000b1', '0c000000-0000-4000-8000-0000000000c1');
insert into public.platform_admins (user_id) values ('0b000000-0000-4000-8000-0000000000b1');

select set_config('request.jwt.claims', '{"sub":"0a000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

select throws_ok(
  $$ select public.request_account_deletion('0b000000-0000-4000-8000-0000000000b1') $$,
  'P0001', 'A Writ admin cannot be deleted here. Ask Writ.', 'a platform admin member cannot be deleted by the client owner');
select ok(public.request_account_deletion('0c000000-0000-4000-8000-0000000000c1') > now() + interval '29 days',
  'a plain member can still be deleted');
reset role;

select is((select erase_after from public.profiles where id = '0b000000-0000-4000-8000-0000000000b1'), null::timestamptz,
  'the refused request changed nothing on the admin profile');
select is((select banned_until from auth.users where id = '0b000000-0000-4000-8000-0000000000b1'), null::timestamptz,
  'the admin can still sign in');

select * from finish();
rollback;
