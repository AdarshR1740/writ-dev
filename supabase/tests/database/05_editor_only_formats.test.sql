-- Only editors create, change or delete formats. Members can read them.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(7);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('c0000000-0000-4000-8000-0000000ca201', 'carol@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-0000000ca201', 'member');
insert into public.formats (id, company_id, name) values
  ('f1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Existing format');

-- Carol (member)
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.formats)::int, 1, 'a member can see the formats');
select throws_ok(
  $$ insert into public.formats (company_id, name) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'Member format') $$,
  '42501', null, 'a member cannot add a format');
update public.formats set name = 'Renamed by member' where id = 'f1000000-0000-4000-8000-000000000001';
delete from public.formats where id = 'f1000000-0000-4000-8000-000000000001';
reset role;
select is((select name from public.formats where id = 'f1000000-0000-4000-8000-000000000001'), 'Existing format', 'a member cannot rename a format');
select is((select count(*) from public.formats)::int, 1, 'a member cannot delete a format');

-- Alice (editor)
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;
select lives_ok(
  $$ insert into public.formats (id, company_id, name) values ('f1000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Editor format') $$,
  'an editor can add a format');
update public.formats set name = 'Renamed by editor' where id = 'f1000000-0000-4000-8000-000000000001';
delete from public.formats where id = 'f1000000-0000-4000-8000-000000000002';
reset role;
select is((select name from public.formats where id = 'f1000000-0000-4000-8000-000000000001'), 'Renamed by editor', 'an editor can rename a format');
select is((select count(*) from public.formats where id = 'f1000000-0000-4000-8000-000000000002')::int, 0, 'an editor can delete a format');

select * from finish();
rollback;
