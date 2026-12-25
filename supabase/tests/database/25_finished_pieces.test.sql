-- Finished pieces: new versions, small corrections, reviews and pieces made from a plan.
-- Numbers in brackets are the acceptance criteria of docs/specs/mcp-finished-pieces.md.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select no_plan();

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('b0000000-0000-4000-8000-00000000b0b0', 'bob@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'member');

create function pg_temp.sign_in(person text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated',
      'sub', case person when 'alice' then 'a0000000-0000-4000-8000-00000000a11c' else 'b0000000-0000-4000-8000-00000000b0b0' end)::text, true)
$$;
create function pg_temp.pid(t text, v integer default 1) returns uuid language sql security definer as $$ select id from public.pieces where title = t and version = v $$;
create function pg_temp.sec(t text, v integer, h text) returns public.piece_sections language sql as $$
  select s from public.piece_sections s where s.piece_id = pg_temp.pid(t, v) and s.heading = h $$;
create function pg_temp.items(t text, v integer) returns integer language sql as $$ select count(*)::integer from public.research_items where piece_id = pg_temp.pid(t, v) $$;
create function pg_temp.old_item(s text, sc text default 'piece') returns uuid language sql as $$
  select id from public.research_items where piece_id = pg_temp.pid('Blog', 1) and statement = s and scope = sc $$;
create function pg_temp.finish(t text, v integer) returns void language sql security definer as $$
  update public.piece_sections set status = 'written' where piece_id = pg_temp.pid(t, v);
  update public.pieces set stage = 'done', signed_off_at = now() where id = pg_temp.pid(t, v) $$;

select pg_temp.sign_in('alice');
set local role authenticated;
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', t, 'Topic'::text, 'keyword'::text, null::uuid, 'Goal'::text, ''::text, ''::text)
  from unnest(array['Blog', 'Post', 'Final one', 'Final many', 'Other', 'Open']) t;
reset role;
update public.pieces set recipe = recipe || '{"contract":{"mode":"full"},"outline":{"mode":"free"},"sections":{"research":true,"brief":true},"research":{"enabled":true,"review":true}}';
update public.pieces set recipe = recipe || '{"outline":{"mode":"off"},"sections":{"research":false,"brief":false}}' where title in ('Post', 'Final one');
update public.piece_contracts set core_question = 'Why?', expectations = '[{"id":"e1","text":"One"},{"id":"e2","text":"Two"}]';
update public.piece_contracts set confirmed_at = '2026-01-01';
insert into public.piece_sections (company_id, piece_id, position, heading, purpose, content, ai_draft, written_by, expectation_ids, status, level) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Blog'), 1, 'First', 'P1', 'Text one', 'Draft one', 'ai_then_writer', '{e1}', 'written', 2),
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Blog'), 2, 'Second', 'P2', 'Text two', null, 'writer', '{e2,gone}', 'written', 3),
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Post'), 1, 'Post', '', 'A post', 'A draft', 'ai_then_writer', '{e1,e2}', 'written', 2),
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Final one'), 1, 'Final one', '', 'Older text', null, 'writer', '{e1}', 'written', 2),
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Final many'), 1, 'A', '', 'Text a', null, 'writer', '{e1}', 'written', 2),
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Final many'), 2, 'B', '', 'Text b', null, 'writer', '{e2}', 'written', 2),
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Other'), 1, 'X', '', 'Text x', null, 'writer', '{e1}', 'written', 2);
insert into public.sources (id, company_id, url, title, origin) values ('50000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'https://a.example/', 'A', 'url');
insert into public.research_items (company_id, piece_id, scope, section_key, source_id, statement, quote, source_type, status, quote_status, quote_check, created_at)
  select 'aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Blog'), x.scope, case when x.scope = 'section' then (pg_temp.sec('Blog', 1, 'First')).id::text end,
         '50000000-0000-4000-8000-000000000001', x.st, 'Quote', 'web', x.status, 'unverified', 'not_found', now() + x.o * interval '1 second'
    from (values (1, 'piece', 'Fact one', 'approved'), (2, 'piece', 'Fact two', 'approved'), (3, 'piece', 'Fact no', 'rejected'),
                 (4, 'section', 'Fact one', 'approved'), (5, 'section', 'Fact two', 'approved')) x(o, scope, st, status);
insert into public.research_items (company_id, piece_id, scope, source_id, statement, source_type, status)
  values ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Other'), 'piece', '50000000-0000-4000-8000-000000000001', 'Other fact', 'web', 'approved');
update public.piece_sections set
  points = jsonb_build_object('points', jsonb_build_array(jsonb_build_object('point', 'P', 'refs', jsonb_build_array(pg_temp.old_item('Fact two', 'section'), pg_temp.old_item('Fact one', 'section'))))),
  brief = jsonb_build_array(jsonb_build_object('text', 'B', 'refs', jsonb_build_array(pg_temp.old_item('Fact one', 'section'))), jsonb_build_object('text', 'No refs', 'refs', '[]'::jsonb))
  where id = (pg_temp.sec('Blog', 1, 'First')).id;
update public.pieces set stage = 'done', signed_off_at = now(), final_check = '{"x":1}', customer_approval = '{"approver":"C"}', image_prompts = '{"variants":[]}' where title <> 'Open';
update public.pieces set final_text = 'The final text' where title like 'Final%';

-- --- A small correction ---
set local role authenticated;
select throws_ok($$ select public.correct_piece(pg_temp.pid('Blog')) $$, 'P0001', 'name the sections to correct', '(24) sections must be named');
select throws_ok($$ select public.correct_piece(pg_temp.pid('Blog'), array[(pg_temp.sec('Other', 1, 'X')).id]) $$, 'P0001', 'a section is not in this piece', '(24) and be in this piece');
select throws_ok($$ select public.correct_piece(pg_temp.pid('Blog'), array[(pg_temp.sec('Blog', 1, 'First')).id], array[gen_random_uuid()]) $$, 'P0001', 'a research item is not in this piece', 'so must the research');
select throws_ok($$ select public.correct_piece(pg_temp.pid('Final many'), array[(pg_temp.sec('Final many', 1, 'A')).id]) $$, 'P0001', 'this piece was signed off with a separate final text', '(30) a separate final text needs a full revision');
select throws_ok($$ select public.correct_piece(pg_temp.pid('Open')) $$, 'P0001', 'only finished pieces can be revised', 'an open piece is refused');
select is((select count(*)::integer from public.pieces), 6, '(33) a refusal leaves nothing behind');
select throws_ok($$ select public.new_version_of(pg_temp.pid('Blog'), '{}', '{}') $$, '42501', null, 'the helper cannot be called');

select lives_ok($$ select public.correct_piece(pg_temp.pid('Blog'), array[(pg_temp.sec('Blog', 1, 'First')).id], array[pg_temp.old_item('Fact two')]) $$, 'a correction is made');
select is((select stage from public.pieces where id = pg_temp.pid('Blog', 2)), 'writing', '(22) it starts at the writing step');
select isnt((select outline_confirmed_at from public.pieces where id = pg_temp.pid('Blog', 2)), null, '(22) with a confirmed outline');
select is((select confirmed_at::date from public.piece_contracts where piece_id = pg_temp.pid('Blog', 2)), '2026-01-01'::date, '(22) and the scope as it was confirmed');
select is((pg_temp.sec('Blog', 2, 'First')).status, 'writing', '(23) the named section is open');
select is((pg_temp.sec('Blog', 2, 'Second')).status, 'written', '(23) the other one is not');
select is((select array_agg(content order by position) from public.piece_sections where piece_id = pg_temp.pid('Blog', 2)), array['Text one', 'Text two'], '(22) the text stays');
select is((select array_agg(level::integer order by position) from public.piece_sections where piece_id = pg_temp.pid('Blog', 2)), array[2, 3], 'and the levels');
select is((pg_temp.sec('Blog', 2, 'First')).ai_draft, 'Draft one', '(28) the record of an AI draft stays');
select is((pg_temp.sec('Blog', 2, 'First')).expectation_ids, array['e1'], '(28) and the scope points');
select is(pg_temp.items('Blog', 2), 2, '(22, 25) one fact in two places; every copy of the other is left out, and nothing rejected comes along');
select is((select count(*)::integer from public.research_items where section_key = (pg_temp.sec('Blog', 2, 'First')).id::text), 1, '(22) section research belongs to the new section');
select is((pg_temp.sec('Blog', 2, 'First')).points #> '{points,0,refs}',
  (select jsonb_build_array(id) from public.research_items where piece_id = pg_temp.pid('Blog', 2) and scope = 'section'), '(25) talking points name the new copy only');
select is((pg_temp.sec('Blog', 2, 'First')).brief #> '{0,refs}', (pg_temp.sec('Blog', 2, 'First')).points #> '{points,0,refs}', '(25) and so does the brief');
select is((select array_agg(distinct quote_check) from public.research_items where piece_id = pg_temp.pid('Blog', 2)), array['not_found'], 'a quote keeps its mark');
select ok((select final_check is null and customer_approval is null and image_prompts is null and signed_off_at is null from public.pieces where id = pg_temp.pid('Blog', 2)), '(27) checks, approval and prompts start empty');
select is((select stage from public.pieces where id = pg_temp.pid('Blog', 1)), 'done', '(33) the old version stays signed off');
select is(pg_temp.items('Blog', 1), 5, '(33) with its research');
select is((select array_agg(detail ->> 'kind' order by action) from public.piece_events where action in ('revised', 'piece_created') and detail ->> 'kind' is not null), array['correction', 'correction'], '(34) both histories say what it was');

-- --- One open version ---
select throws_ok($$ select public.revise_piece(pg_temp.pid('Blog', 1), false) $$, 'P0001', 'v2 is in progress already', '(31) no full revision beside it');
select throws_ok($$ select public.correct_piece(pg_temp.pid('Blog', 1), array[(pg_temp.sec('Blog', 1, 'First')).id]) $$, 'P0001', 'v2 is in progress already', '(31) and no correction');
select lives_ok($$ select public.mark_reviewed(pg_temp.pid('Blog', 1), 'Checked') $$, '(18) v1 can be confirmed while v2 is unfinished');
reset role;
select pg_temp.finish('Blog', 2);
set local role authenticated;
select throws_ok($$ select public.mark_reviewed(pg_temp.pid('Blog', 1)) $$, 'P0001', 'v1 was replaced by v2', '(18) not after v2 is signed off');
select throws_ok($$ select public.mark_reviewed(pg_temp.pid('Open')) $$, 'P0001', 'only finished pieces are reviewed this way', '(18) nor an unfinished piece');
select throws_ok($$ select public.mark_reviewed(pg_temp.pid('Other'), repeat('x', 1001)) $$, 'P0001', 'the note has at most 1000 characters', '(16) a long note is refused');
select lives_ok($$ select public.mark_reviewed(pg_temp.pid('Other'), 'All figures checked') $$, '(17) a review is saved');
select is((select review_due_at from public.pieces where title = 'Other'), (now() + interval '12 months')::date, '(17) with the next date');
select is((select detail ->> 'note' from public.piece_events where piece_id = pg_temp.pid('Other') and action = 'reviewed_still_current'), 'All figures checked', '(17) and the note');

-- --- A full revision, called as the web app does ---
select lives_ok($$ select public.revise_piece(source_piece => pg_temp.pid('Blog', 1), use_current_recipe => false,
  carry => (select array_agg(id) from public.research_items where piece_id = pg_temp.pid('Blog', 1) and status = 'approved')) $$, '(32) an older version can be revised');
select is((select stage from public.pieces where id = pg_temp.pid('Blog', 3)), 'contract', '(26) it starts at the scope');
select is((select confirmed_at from public.piece_contracts where piece_id = pg_temp.pid('Blog', 3)), null, '(26) which is confirmed again');
select is(pg_temp.items('Blog', 3), 2, '(29) each fact is carried once');
select is((select array_agg(distinct scope) from public.research_items where piece_id = pg_temp.pid('Blog', 3)), array['piece'], '(26) to the piece');
select is((select revised_by from public.pieces where id = pg_temp.pid('Blog', 2)), pg_temp.pid('Blog', 3), '(32) v3 replaces v2');
select is((select revised_by from public.pieces where id = pg_temp.pid('Blog', 1)), pg_temp.pid('Blog', 2), '(32) and v1 stays replaced by v2');
select is((select detail ->> 'carried_items' from public.piece_events where piece_id = pg_temp.pid('Blog', 3) and action = 'piece_created'), '2', 'the history has the right number');
reset role;
select public.enter_stage(pg_temp.pid('Blog', 3), 'outline');
select is((pg_temp.sec('Blog', 3, 'First')).ai_draft, 'Draft one', '(28) a full revision keeps the record of an AI draft');
select is((pg_temp.sec('Blog', 3, 'Second')).ai_draft, null, '(28) and of text written by hand');
select is((pg_temp.sec('Blog', 3, 'Second')).expectation_ids, array['e2'], '(28) and the scope points that still exist');
select is((pg_temp.sec('Blog', 3, 'Second')).level::integer, 3, 'and the sub-headings');
select pg_temp.finish('Blog', 3);
set local role authenticated;
select public.revise_piece(pg_temp.pid('Blog', 1), false, (select array_agg(id) from public.research_items
  where piece_id = pg_temp.pid('Blog', 1) and status = 'approved' and id <> pg_temp.old_item('Fact two')));
select is((select array_agg(statement) from public.research_items where piece_id = pg_temp.pid('Blog', 4)), array['Fact one'], '(29) a fact with one copy left out is not carried');

-- --- A separate final text ---
select lives_ok($$ select public.correct_piece(pg_temp.pid('Final one')) $$, '(24) a piece with one section needs no name');
select is((pg_temp.sec('Final one', 2, 'Final one')).content, 'The final text', '(30) and starts from the text that was signed off');
select is((pg_temp.sec('Final one', 2, 'Final one')).status, 'writing', 'its section is open');
select public.revise_piece(pg_temp.pid('Final many'), false);
select ok((select origin_notes from public.pieces where id = pg_temp.pid('Final many', 2)) like '%v1 was signed off with a separate final text. Compare it with the sections before you write.', '(30) a full revision says so in the notes');
select public.revise_piece(pg_temp.pid('Post'), false);
reset role;
select public.enter_stage(pg_temp.pid('Post', 2), 'outline');
select is((pg_temp.sec('Post', 2, 'Post')).ai_draft, 'A draft', '(28) a post keeps the record too');

-- --- Pieces from a plan ---
insert into public.formats (id, company_id, name, recipe) values ('f0000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Social', (select recipe from public.pieces where id = pg_temp.pid('Post')));
set local role authenticated;
create function pg_temp.plan(sh text, src uuid[]) returns uuid language sql as $$
  insert into public.repurpose_plans (company_id, shape, target_format_id, source_piece_ids, proposal, created_by)
    values ('aaaaaaaa-0000-4000-8000-00000000000a', sh, 'f0000000-0000-4000-8000-000000000001', src, '{"entries":[],"gaps":[],"not_translated":[]}', auth.uid()) returning id $$;
create temp table plans as select 'split' as name, pg_temp.plan('split', array[pg_temp.pid('Blog', 1)]) as id
  union all select 'open', pg_temp.plan('split', array[pg_temp.pid('Open')]) union all select 'gone', pg_temp.plan('split', array[pg_temp.pid('Final many')]);
create function pg_temp.pl(n text) returns uuid language sql as $$ select id from plans where name = n $$;
create function pg_temp.entry(h text, item uuid default null) returns jsonb language sql as $$
  select jsonb_build_object('heading', h, 'angle', '', 'notes', '', 'item_ids', case when item is null then '[]'::jsonb else jsonb_build_array(item) end, 'sections', '[]'::jsonb) $$;

create temp table basis as select public.repurpose_plan_basis(pg_temp.pl('split')) as b;
update public.repurpose_plans set instructions = 'Changed' where id = pg_temp.pl('split');
select throws_ok($$ select public.create_from_plan(pg_temp.pl('split'), jsonb_build_array(pg_temp.entry('S1')), (select b from basis)) $$, 'P0001', 'the plan changed after it was read', '(45) a changed plan is refused');
select throws_ok($$ select public.create_from_plan(pg_temp.pl('split'), jsonb_build_array(pg_temp.entry('S1'),
  pg_temp.entry('S2', (select id from public.research_items where statement = 'Other fact')))) $$, 'P0001', 'a research item of this plan is not an approved item of its sources', '(48) research of another piece is refused');
select throws_ok($$ select public.create_from_plan(pg_temp.pl('split'), jsonb_build_array(pg_temp.entry('S1', pg_temp.old_item('Fact no')))) $$, 'P0001', 'a research item of this plan is not an approved item of its sources', '(48) and so is a rejected item');
select throws_ok($$ select public.create_from_plan(pg_temp.pl('open'), jsonb_build_array(pg_temp.entry('S1'))) $$, 'P0001', 'a source piece of this plan is not signed off', '(48) an unfinished source is refused');
select is((select count(*)::integer from public.pieces where title in ('S1', 'S2')), 0, '(47) a refusal creates nothing');
select lives_ok($$ select public.create_from_plan(pg_temp.pl('split'), jsonb_build_array(pg_temp.entry('S1', pg_temp.old_item('Fact one')), pg_temp.entry('S2')),
  public.repurpose_plan_basis(pg_temp.pl('split'))) $$, '(47) the pieces are created');
select is((select count(*)::integer from public.piece_links where from_piece = pg_temp.pid('Blog', 1) and kind = 'split'), 2, '(47) with their links');
select is((select quote_check from public.research_items where piece_id = pg_temp.pid('S1')), 'not_found', '(49) a quote keeps its mark');
-- As the web app calls it: no basis, and both copies of one fact ticked.
select lives_ok($$ select public.create_from_plan(plan => pg_temp.plan('split', array[pg_temp.pid('Blog', 1)]),
  entries => jsonb_build_array(jsonb_set(pg_temp.entry('S4'), '{item_ids}', jsonb_build_array(pg_temp.old_item('Fact one'), pg_temp.old_item('Fact one', 'section'))))) $$, 'the call of the web app still works');
select is(pg_temp.items('S4', 1), 1, '(29) one fact is carried once here too');
select is((select detail ->> 'carried_items' from public.piece_events where piece_id = pg_temp.pid('S4') and action = 'piece_created'), '1', 'and the history says one');
select throws_ok($$ select public.create_from_plan(pg_temp.pl('split'), jsonb_build_array(pg_temp.entry('S3'))) $$, 'P0001', 'this plan was already used', '(46) a plan is used once');
select is((select cardinality(created_pieces) from public.repurpose_plans where id = pg_temp.pl('split')), 2, '(46) and names what it made');
reset role;
delete from public.pieces where title = 'Final many' and version = 1;
set local role authenticated;
select throws_ok($$ select public.create_from_plan(plan => pg_temp.pl('gone'), entries => jsonb_build_array(pg_temp.entry('S1'))) $$, 'P0001', 'a source piece of this plan no longer exists', '(48) a deleted source is refused');

-- --- Another person ---
select pg_temp.sign_in('bob');
select throws_ok($$ select public.correct_piece(pg_temp.pid('Other')) $$, 'P0001', 'piece not found', 'a stranger cannot correct a piece');
select throws_ok($$ select public.revise_piece(pg_temp.pid('Other'), false) $$, 'P0001', 'piece not found', 'nor revise it');
select throws_ok($$ select public.repurpose_plan_basis(pg_temp.pl('gone')) $$, 'P0001', 'plan not found', 'nor read a plan');
reset role;
set local role anon;
select throws_ok($$ select public.correct_piece(gen_random_uuid()) $$, '42501', null, 'nobody can without signing in');
select throws_ok($$ select public.create_from_plan(gen_random_uuid(), '[]') $$, '42501', null, 'also not from a plan');
reset role;

select * from finish();
rollback;
