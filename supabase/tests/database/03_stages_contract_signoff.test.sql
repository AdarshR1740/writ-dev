-- The rules the database keeps about a piece's stages: where enter_stage sends it, when a contract can be confirmed,
-- and that the text of a signed-off piece is final.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(19);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('c0000000-0000-4000-8000-0000000ca201', 'carol@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-0000000ca201', 'member');

-- Three pieces, made the way the app makes them.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Signed off test', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Stage test', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Contract test', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
reset role;

-- --- The text of a signed-off piece is final ---

insert into public.piece_sections (id, company_id, piece_id, position, heading, content, status) values
  ('51000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', (select id from public.pieces where title = 'Signed off test'), 1, 'One', 'First draft', 'written');
update public.pieces set stage = 'writing' where title = 'Signed off test';

select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ update public.piece_sections set content = 'Second draft' where id = '51000000-0000-4000-8000-000000000001' $$,
  'the text of a section can be edited while the piece is being written');

reset role;
update public.pieces set stage = 'done' where title = 'Signed off test';
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$ update public.piece_sections set content = 'Third draft' where id = '51000000-0000-4000-8000-000000000001' $$,
  'this piece is signed off%', 'the text of a signed-off piece cannot be edited from a browser');
select throws_like($$ update public.piece_sections set heading = 'New heading' where id = '51000000-0000-4000-8000-000000000001' $$,
  'this piece is signed off%', 'nor can its headings');
select lives_ok($$ update public.piece_sections set fact_check = '{}'::jsonb where id = '51000000-0000-4000-8000-000000000001' $$,
  'a check result on a signed-off piece is not guarded');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok($$ update public.piece_sections set content = 'Server write' where id = '51000000-0000-4000-8000-000000000001' $$,
  'the server''s own writes are not stopped by the guard');
reset role;

-- --- enter_stage ---

update public.pieces set recipe = '{"contract":{"mode":"off"},"research":{"enabled":true}}'::jsonb where title = 'Stage test';
select is(public.enter_stage((select id from public.pieces where title = 'Stage test'), 'contract'), 'research',
  'a switched-off contract step is skipped');

update public.pieces set recipe = '{"research":{"enabled":false},"outline":{"mode":"free"}}'::jsonb where title = 'Stage test';
-- Research is always on (migration 20261110): a trigger puts `research.enabled` back to true, so the step is never skipped.
select is(public.enter_stage((select id from public.pieces where title = 'Stage test'), 'research'), 'research',
  'research is never skipped: a recipe that switches it off is corrected');

update public.pieces set recipe = '{"outline":{"mode":"off"},"sections":{"research":false,"brief":false}}'::jsonb where title = 'Stage test';
select is(public.enter_stage((select id from public.pieces where title = 'Stage test'), 'outline'), 'writing',
  'with no outline step, the piece goes straight to writing');
select is((select count(*) from public.piece_sections where piece_id = (select id from public.pieces where title = 'Stage test'))::int, 1,
  'and gets one section');
select is((select status from public.piece_sections where piece_id = (select id from public.pieces where title = 'Stage test')), 'writing',
  'that starts at the writing step');
select ok((select outline_confirmed_at is not null from public.pieces where title = 'Stage test'), 'and the outline counts as confirmed');
select public.enter_stage((select id from public.pieces where title = 'Stage test'), 'outline');
select is((select count(*) from public.piece_sections where piece_id = (select id from public.pieces where title = 'Stage test'))::int, 1,
  'entering the step again does not add a second section');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.enter_stage((select id from public.pieces where title = 'Stage test'), 'research') $$,
  '42501', null, 'a browser cannot move a piece between stages directly');

-- --- Confirming the contract ---

select throws_ok($$ select public.confirm_contract((select id from public.pieces where title = 'Contract test')) $$,
  'P0001', 'add the core question first', 'a contract needs its core question');
select lives_ok($$ update public.piece_contracts set core_question = 'Why weekly?' where piece_id = (select id from public.pieces where title = 'Contract test') $$,
  'the core question can be written');
select throws_ok($$ select public.confirm_contract((select id from public.pieces where title = 'Contract test')) $$,
  'P0001', 'add at least one expectation first', 'and at least one expectation');
select lives_ok($$ update public.piece_contracts set expectations = '[{"id":"e1","text":"Shows the evidence"}]'::jsonb where piece_id = (select id from public.pieces where title = 'Contract test') $$,
  'an expectation can be added');
select lives_ok($$ select public.confirm_contract((select id from public.pieces where title = 'Contract test')) $$, 'then the contract can be confirmed');
select ok((select confirmed_at is not null from public.piece_contracts where piece_id = (select id from public.pieces where title = 'Contract test')), 'and it records when');

select * from finish();
rollback;
