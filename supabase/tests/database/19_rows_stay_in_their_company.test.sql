-- A signed-in person cannot move their section, scope, piece, style profile or repurpose plan to another company's piece or
-- format, cannot use another company's source, and cannot move a row to another company. An editor cannot give a
-- team member's row to someone else. The server functions read rows by piece_id or format_id alone, so such a link would carry text
-- from one company into the other's prompts and results. (18 is used on another branch.)

begin;
select plan(31);

-- Bob is a member of B only. Dana is a plain member of A and an editor of B. Erin is an editor of A. Olga owns B. Zoe is in no
-- company.
insert into auth.users (id, email) values
  ('b0000000-0000-4000-8000-0000000000b0', 'bob@example.com'),
  ('d0000000-0000-4000-8000-0000000000d0', 'dana@example.com'),
  ('e0000000-0000-4000-8000-0000000000e0', 'erin@example.com'),
  ('00000000-0000-4000-8000-00000000001a', 'olga@example.com'),
  ('00000000-0000-4000-8000-00000000002e', 'zoe@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'e0000000-0000-4000-8000-0000000000e0', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', 'd0000000-0000-4000-8000-0000000000d0', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-0000000000e0', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'd0000000-0000-4000-8000-0000000000d0', 'member'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'd0000000-0000-4000-8000-0000000000d0', 'editor'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-0000000000b0', 'member'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000001a', 'owner');

-- The same rows in each company: ids end in a for company A and in b for company B. The piece ...1a has no scope row of its own.
insert into public.formats (id, company_id, name) values
  ('f0000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Format A'),
  ('f0000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b', 'Format B');
insert into public.pieces (id, company_id, title, format_id, created_by) values
  ('10000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Piece A', 'f0000000-0000-4000-8000-00000000000a', 'e0000000-0000-4000-8000-0000000000e0'),
  ('10000000-0000-4000-8000-00000000001a', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Bare piece A', null, 'e0000000-0000-4000-8000-0000000000e0'),
  ('10000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b', 'Piece B', 'f0000000-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-0000000000b0');
insert into public.piece_contracts (piece_id, company_id) values
  ('10000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a'),
  ('10000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b');
insert into public.piece_sections (id, company_id, piece_id, position, heading) values
  ('20000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-00000000000a', 1, 'Section A'),
  ('20000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-00000000000b', 1, 'Section B');
insert into public.sources (id, company_id, title, origin) values
  ('30000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Source A', 'paste'),
  ('30000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b', 'Source B', 'paste');
insert into public.cards (id, company_id, type, claim, citation, created_by) values
  ('40000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a', 'lesson', 'Card A', 'public', 'e0000000-0000-4000-8000-0000000000e0'),
  ('40000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b', 'lesson', 'Card B', 'public', 'b0000000-0000-4000-8000-0000000000b0');
insert into public.threads (id, company_id, piece_id, subject) values
  ('50000000-0000-4000-8000-00000000000a', 'aaaaaaaa-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-00000000000a', 'contract');
insert into public.repurpose_plans (id, company_id, shape, target_format_id, source_piece_ids, created_by) values
  ('60000000-0000-4000-8000-00000000000b', 'bbbbbbbb-0000-4000-8000-00000000000b', 'adapt', 'f0000000-0000-4000-8000-00000000000b',
   array['10000000-0000-4000-8000-00000000000b']::uuid[], 'b0000000-0000-4000-8000-0000000000b0');

-- Bob, who has nothing to do with company A but knows its ids.
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-0000000000b0","role":"authenticated"}', true);
set local role authenticated;

-- 1. The gap that started this: his section in company A's piece.
select throws_ok(
  $$ update public.piece_sections set piece_id = '10000000-0000-4000-8000-00000000000a' where id = '20000000-0000-4000-8000-00000000000b' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'a section cannot move to another company''s piece');
-- 2. The scope row. (A piece that has its own is protected by the primary key as well.)
select throws_ok(
  $$ update public.piece_contracts set piece_id = '10000000-0000-4000-8000-00000000001a' where piece_id = '10000000-0000-4000-8000-00000000000b' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'a scope cannot move to another company''s piece');
-- 3. His piece with company A's format: the server would put A's style profile in his prompts.
select throws_ok(
  $$ update public.pieces set format_id = 'f0000000-0000-4000-8000-00000000000a' where id = '10000000-0000-4000-8000-00000000000b' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'a piece cannot use another company''s format');
-- 4. His style profile on company A's format: the server would find two profiles for A's pieces.
select throws_ok(
  $$ update public.context_documents set format_id = 'f0000000-0000-4000-8000-00000000000a' where format_id = 'f0000000-0000-4000-8000-00000000000b' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'a style profile cannot move to another company''s format');
-- 5, 6. His plan with company A's piece or format: create_from_plan would copy A's goal, audience notes and recipe.
select throws_ok(
  $$ update public.repurpose_plans set source_piece_ids = array['10000000-0000-4000-8000-00000000000a']::uuid[] where id = '60000000-0000-4000-8000-00000000000b' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'a plan cannot switch to another company''s piece');
select throws_ok(
  $$ update public.repurpose_plans set target_format_id = 'f0000000-0000-4000-8000-00000000000a' where id = '60000000-0000-4000-8000-00000000000b' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'or to another company''s format');
-- 7, 8. A research item made from his own card, with company A's source or item attached.
select throws_ok(
  $$ insert into public.research_items (company_id, piece_id, card_id, statement, source_type, source_id)
     values ('bbbbbbbb-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-00000000000b', '40000000-0000-4000-8000-00000000000b', 'x', 'card',
             '30000000-0000-4000-8000-00000000000a') $$,
  '42501', null, 'a research item cannot use another company''s source');
select throws_ok(
  $$ insert into public.research_items (company_id, piece_id, card_id, statement, source_type)
     values ('bbbbbbbb-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-00000000000a', '40000000-0000-4000-8000-00000000000b', 'x', 'card') $$,
  '42501', null, 'or be added to another company''s piece');
-- 9. Conversations have no update policy, and a message needs a conversation of the same company.
select throws_ok(
  $$ insert into public.thread_messages (company_id, thread_id, role, content, created_by)
     values ('bbbbbbbb-0000-4000-8000-00000000000b', '50000000-0000-4000-8000-00000000000a', 'writer', 'x', 'b0000000-0000-4000-8000-0000000000b0') $$,
  '42501', null, 'a message cannot be added to another company''s conversation');

-- Dana is in both companies, so the policies let her write in both. She still cannot carry a row across: in company A she may
-- not delete a piece or a card, and moving it away would be the same thing.
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-0000000000d0","role":"authenticated"}', true);

-- 10 to 17.
select throws_ok(
  $$ update public.pieces set company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' where id = '10000000-0000-4000-8000-00000000000a' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'a piece cannot move to another company');
select throws_ok(
  $$ update public.piece_sections set company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' where id = '20000000-0000-4000-8000-00000000000a' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'nor a section');
select throws_ok(
  $$ update public.piece_contracts set company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' where piece_id = '10000000-0000-4000-8000-00000000000a' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'nor a scope');
select throws_ok(
  $$ update public.context_documents set company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' where format_id = 'f0000000-0000-4000-8000-00000000000a' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'nor a style profile');
select throws_ok(
  $$ update public.cards set company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' where id = '40000000-0000-4000-8000-00000000000a' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'nor a card');
select throws_ok(
  $$ update public.sources set company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' where id = '30000000-0000-4000-8000-00000000000a' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'nor a source');
select throws_ok(
  $$ update public.repurpose_plans set company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' where id = '60000000-0000-4000-8000-00000000000b' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'nor a plan');
-- Only an editor may change a format, so here she is an editor of both.
reset role;
update public.memberships set role = 'editor' where user_id = 'd0000000-0000-4000-8000-0000000000d0';
set local role authenticated;
select throws_ok(
  $$ update public.formats set company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' where id = 'f0000000-0000-4000-8000-00000000000a' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'nor a format, even by an editor of both');

-- 18 to 20. The team list. She is an editor of B, not its owner.
select throws_ok(
  $$ update public.memberships set user_id = '00000000-0000-4000-8000-00000000002e' where company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' and role = 'owner' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'an editor cannot give the owner''s place to another account');
select throws_ok(
  $$ update public.memberships set company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' where user_id = 'b0000000-0000-4000-8000-0000000000b0' $$,
  'P0001', 'a row cannot be moved to another company, piece, format or person', 'nor move a person to another company');
select is((select user_id from public.memberships where company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' and role = 'owner'),
  '00000000-0000-4000-8000-00000000001a'::uuid, 'and the owner is still the owner');

-- Ordinary work goes on as before.
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-0000000000b0","role":"authenticated"}', true);

-- 21 to 25.
select lives_ok($$ update public.piece_sections set content = 'New text', piece_id = piece_id where id = '20000000-0000-4000-8000-00000000000b' $$, 'a section can still be edited');
select lives_ok($$ update public.pieces set title = 'New title' where id = '10000000-0000-4000-8000-00000000000b' $$, 'and a piece');
select lives_ok($$ update public.piece_contracts set core_question = 'Why?' where piece_id = '10000000-0000-4000-8000-00000000000b' $$, 'and a scope');
select lives_ok($$ update public.repurpose_plans set instructions = 'Short' where id = '60000000-0000-4000-8000-00000000000b' $$, 'and a plan');
select lives_ok(
  $$ insert into public.research_items (company_id, piece_id, card_id, statement, source_type)
     values ('bbbbbbbb-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-00000000000b', '40000000-0000-4000-8000-00000000000b', 'x', 'card') $$,
  'a card can still be added to a piece as research');

-- 26. An editor can still change a person's role. 27, 28. Deleting a format clears it from its pieces: the database does that itself, not the person.
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-0000000000d0","role":"authenticated"}', true);
select results_eq($$ update public.memberships set role = 'editor' where user_id = 'b0000000-0000-4000-8000-0000000000b0' returning role $$, $$ values ('editor') $$, 'an editor can still change a role');
select lives_ok($$ delete from public.formats where id = 'f0000000-0000-4000-8000-00000000000b' $$, 'an editor can still delete a format that a piece uses');
select is((select format_id from public.pieces where id = '10000000-0000-4000-8000-00000000000b'), null, 'and the piece stays, with no format');

-- 29. A security definer function may move a row, also when a signed-in person calls it. No function does so today, so this one
-- is made here.
reset role;
create function public.test_set_format(piece uuid, format uuid) returns void language sql security definer set search_path = public as
  $$ update pieces set format_id = format where id = piece $$;
set local role authenticated;
select lives_ok(
  $$ select public.test_set_format('10000000-0000-4000-8000-00000000001a', 'f0000000-0000-4000-8000-00000000000a') $$,
  'a security definer function can still set a format');

-- 30. Nor are the server functions stopped.
reset role;
set local role service_role;
select lives_ok($$ update public.pieces set format_id = null where id = '10000000-0000-4000-8000-00000000001a' $$, 'the server role can still change a format');

-- 31. After all of the above, no section of company B is in company A's piece.
reset role;
select is((select count(*) from public.piece_sections where piece_id = '10000000-0000-4000-8000-00000000000a')::int, 1, 'company A''s piece has only its own section');

select * from finish();
rollback;
