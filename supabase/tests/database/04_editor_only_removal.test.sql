-- Only editors remove people, delete cards, and delete house-file inputs. Members cannot.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(8);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('c0000000-0000-4000-8000-0000000ca201', 'carol@example.com'),
  ('d0000000-0000-4000-8000-0000000da401', 'dave@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-0000000ca201', 'member'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-0000000da401', 'member');
insert into public.context_documents (id, company_id, kind) values
  ('dddddddd-0000-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-00000000000a', 'icp');
insert into public.context_inputs (id, company_id, document_id, origin, content, created_by) values
  ('11111111-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'dddddddd-0000-4000-8000-0000000000d1', 'paste', 'one', 'a0000000-0000-4000-8000-00000000a11c'),
  ('11111111-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', 'dddddddd-0000-4000-8000-0000000000d1', 'paste', 'two', 'a0000000-0000-4000-8000-00000000a11c');
insert into public.cards (id, company_id, type, claim, citation, created_by) values
  ('22222222-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'story', 'claim one', 'public', 'a0000000-0000-4000-8000-00000000a11c'),
  ('22222222-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', 'story', 'claim two', 'public', 'a0000000-0000-4000-8000-00000000a11c');

-- Carol (member): every delete matches no row.
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
set local role authenticated;
delete from public.cards where id = '22222222-0000-4000-8000-000000000001';
delete from public.context_inputs where id = '11111111-0000-4000-8000-000000000001';
delete from public.memberships where user_id = 'd0000000-0000-4000-8000-0000000da401';
delete from public.memberships where user_id = 'c0000000-0000-4000-8000-0000000ca201';
reset role;
select is((select count(*) from public.cards)::int, 2, 'a member cannot delete a card');
select is((select count(*) from public.context_inputs)::int, 2, 'a member cannot delete a house-file input');
select is((select count(*) from public.memberships where user_id = 'd0000000-0000-4000-8000-0000000da401')::int, 1, 'a member cannot remove another person');
select is((select count(*) from public.memberships where user_id = 'c0000000-0000-4000-8000-0000000ca201')::int, 1, 'a member cannot leave');

-- Alice (editor): deletes work.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;
delete from public.cards where id = '22222222-0000-4000-8000-000000000001';
delete from public.context_inputs where id = '11111111-0000-4000-8000-000000000001';
delete from public.memberships where user_id = 'd0000000-0000-4000-8000-0000000da401';
reset role;
select is((select count(*) from public.cards)::int, 1, 'an editor can delete a card');
select is((select count(*) from public.context_inputs)::int, 1, 'an editor can delete a house-file input');
select is((select count(*) from public.memberships where user_id = 'd0000000-0000-4000-8000-0000000da401')::int, 0, 'an editor can remove a member');

-- The last editor stays blocked.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$ delete from public.memberships where user_id = 'a0000000-0000-4000-8000-00000000a11c' $$,
  'P0001', 'a company needs at least one editor', 'the last editor cannot leave');
reset role;

select * from finish();
rollback;
