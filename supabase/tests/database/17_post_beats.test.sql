-- Beats: a post is one section planned as an ordered list, and saving or confirming the plan never touches its text.
-- Spec: docs/specs/post-beats.md. Run with: npx -y supabase@2.122.1 test db

begin;
select plan(34);

insert into auth.users (id, email) values ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'editor');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Post', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Plain', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Article', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
reset role;

create function pg_temp.pid(t text) returns uuid language sql as $$ select id from public.pieces where title = t order by version desc limit 1 $$;
create function pg_temp.sec(t text) returns public.piece_sections language sql as $$ select s from public.piece_sections s where s.piece_id = pg_temp.pid(t) $$;
create function pg_temp.points(n integer) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('id', 'e' || i, 'text', 'Point ' || i) order by i) from generate_series(1, n) i $$;
create function pg_temp.beat(n text, l text) returns jsonb language sql as $$ select jsonb_build_object('name', n, 'note', l) $$;
create function pg_temp.save(b jsonb) returns void language sql as $$
  select public.save_outline(pg_temp.pid('Post'), jsonb_build_array(jsonb_build_object('heading', 'Ignored', 'structure', b))) $$;

update public.pieces set recipe = '{"contract":{"mode":"full"},"research":{"enabled":true,"review":false,"manual":true},"outline":{"mode":"beats","template":["Hook","Point","Proof","Close"]},"sections":{"research":false,"brief":false}}'::jsonb
  where title = 'Post';
update public.pieces set recipe = '{"contract":{"mode":"full"},"research":{"enabled":true,"review":false,"manual":true},"outline":{"mode":"off"},"sections":{"research":false,"brief":false}}'::jsonb
  where title = 'Plain';

-- --- Scope ---
set local role authenticated;
update public.piece_contracts set core_question = 'Why?', expectations = pg_temp.points(8) where piece_id = pg_temp.pid('Post');
select throws_ok($$ select public.confirm_contract(pg_temp.pid('Post')) $$, 'P0001', 'this format allows at most 7 expectations', 'a post''s scope refuses 8 points');
update public.piece_contracts set expectations = pg_temp.points(7) where piece_id = pg_temp.pid('Post');
select lives_ok($$ select public.confirm_contract(pg_temp.pid('Post')) $$, 'and takes 7');

-- --- Reaching the Outline step ---
select lives_ok($$ select public.complete_piece_research(pg_temp.pid('Post')) $$, 'research can be finished');
select is((select stage from public.pieces where id = pg_temp.pid('Post')), 'outline', 'the piece waits at the Outline step');
select is((select count(*) from public.piece_sections where piece_id = pg_temp.pid('Post'))::int, 1, 'with one section');
select is((pg_temp.sec('Post')).heading, 'Post', 'headed with the piece''s title');
select is((select string_agg(b ->> 'name', ',') from jsonb_array_elements((pg_temp.sec('Post')).structure) b), 'Hook,Point,Proof,Close', 'and the format''s beats');
select throws_ok($$ select public.confirm_outline(pg_temp.pid('Post')) $$, 'P0001', 'fill in at least one beat first', 'empty beats cannot be confirmed');

-- --- Saving beats ---
select lives_ok($$ select pg_temp.save(jsonb_build_array(pg_temp.beat(' Hook ', 'the audit'), pg_temp.beat('Proof', ''), pg_temp.beat('', ''))) $$, 'beats are saved');
select is((pg_temp.sec('Post')).structure, '[{"type":"beat","name":"Hook","note":"the audit"},{"type":"beat","name":"Proof","note":""}]'::jsonb, 'trimmed, with a line-less beat kept and an empty row dropped');
select is((pg_temp.sec('Post')).heading, 'Post', 'and the heading is not changed');
select throws_ok($$ select pg_temp.save((select jsonb_agg(pg_temp.beat('B', 'l')) from generate_series(1, 9))) $$, 'P0001', 'a post can have at most 8 beats', 'nine beats are refused');
select throws_ok($$ select pg_temp.save(jsonb_build_array(pg_temp.beat(repeat('n', 61), 'l'))) $$, 'P0001', 'a beat name can have at most 60 characters', 'a long name is refused');
select throws_ok($$ select pg_temp.save(jsonb_build_array(pg_temp.beat('B', repeat('l', 301)))) $$, 'P0001', 'a beat line can have at most 300 characters', 'a long line is refused');
select throws_ok($$ select public.save_outline(pg_temp.pid('Post'), '[]'::jsonb) $$, 'P0001', 'a post has exactly one section', 'the section cannot be removed');
select throws_ok($$ select public.save_outline(pg_temp.pid('Post'), '[{"heading":"A","structure":[]},{"heading":"B","structure":[]}]'::jsonb) $$, 'P0001', 'a post has exactly one section', 'nor a second one added');
select throws_ok($$ select public.apply_alignment_fixes(pg_temp.pid('Post'), '{"add_sections":[{"heading":"More"}]}'::jsonb) $$, 'P0001', 'this format has no outline sections', 'nor by the analysis fixes');
select pg_temp.save(jsonb_build_array(pg_temp.beat('', 'a line')));
select throws_ok($$ select public.confirm_outline(pg_temp.pid('Post')) $$, 'P0001', 'give every beat a name first', 'a filled beat needs a name');

-- --- Confirming ---
select pg_temp.save(jsonb_build_array(pg_temp.beat('Hook', 'the audit'), pg_temp.beat('Proof', '')));
select lives_ok($$ select public.confirm_outline(pg_temp.pid('Post')) $$, 'filled beats are confirmed');
select is((select stage from public.pieces where id = pg_temp.pid('Post')), 'writing', 'and the piece moves to Writing');
select is(jsonb_array_length((pg_temp.sec('Post')).structure), 1, 'without the beat that had no line');
select is(cardinality((pg_temp.sec('Post')).expectation_ids), 7, 'and the post owes every scope point');
select is((pg_temp.sec('Post')).status, 'writing', 'ready to write, with nothing to prepare');

-- --- Going back ---
update public.piece_sections set content = 'My post' where piece_id = pg_temp.pid('Post');
select throws_like($$ select public.reopen_contract(pg_temp.pid('Post')) $$, 'writing has started%', 'the scope waits for the outline to be reopened');
select public.reopen_outline(pg_temp.pid('Post'));
select pg_temp.save(jsonb_build_array(pg_temp.beat('Hook', 'a new line')));
select is((pg_temp.sec('Post')).content, 'My post', 'saving beats without a section id keeps the text');
select public.reopen_contract(pg_temp.pid('Post'));
update public.piece_contracts set expectations = '[{"id":"n1","text":"New"}]'::jsonb where piece_id = pg_temp.pid('Post');
select public.confirm_contract(pg_temp.pid('Post'));
select public.complete_piece_research(pg_temp.pid('Post'));
select is((pg_temp.sec('Post')).structure #>> '{0,note}', 'a new line', 'changing the scope keeps the beats');
select public.confirm_outline(pg_temp.pid('Post'));
select is((pg_temp.sec('Post')).expectation_ids, array['n1'], 'and the post owes the new points');
select is((pg_temp.sec('Post')).content, 'My post', 'with its text still there');

-- --- A piece with no outline step follows the scope too ---
update public.piece_contracts set core_question = 'Why?', expectations = pg_temp.points(2) where piece_id = pg_temp.pid('Plain');
select public.confirm_contract(pg_temp.pid('Plain'));
select public.complete_piece_research(pg_temp.pid('Plain'));
select public.reopen_contract(pg_temp.pid('Plain'));
update public.piece_contracts set expectations = '[{"id":"n1","text":"New"}]'::jsonb where piece_id = pg_temp.pid('Plain');
select public.confirm_contract(pg_temp.pid('Plain'));
select public.complete_piece_research(pg_temp.pid('Plain'));
select is((pg_temp.sec('Plain')).expectation_ids, array['n1'], 'a section with no outline step owes the changed points');
reset role;

-- --- Revisions ---
update public.pieces set stage = 'done' where id = pg_temp.pid('Post');
insert into public.piece_sections (company_id, piece_id, position, heading, content, structure, status) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Article'), 1, 'One', 'First', '[{"type":"answer","note":"x"}]', 'written'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Article'), 2, 'Two', 'Second', null, 'written');
update public.pieces set stage = 'done', recipe = (select recipe from public.pieces where id = pg_temp.pid('Post')) where id = pg_temp.pid('Article');
set local role authenticated;
select public.revise_piece(pg_temp.pid('Post'), false);
select public.revise_piece(pg_temp.pid('Article'), false);
reset role;
select public.enter_stage(pg_temp.pid('Post'), 'outline');
select public.enter_stage(pg_temp.pid('Article'), 'outline');
select is((pg_temp.sec('Post')).structure #>> '{0,note}', 'a new line', 'a revision starts with its own beats');
select is((pg_temp.sec('Post')).content, 'My post', 'and its text');
select is((pg_temp.sec('Article')).content, E'First\n\nSecond', 'an article revised as a post has its texts joined');
select is((select string_agg(b ->> 'name', ',') from jsonb_array_elements((pg_temp.sec('Article')).structure) b), 'Hook,Point,Proof,Close', 'and the format''s beats');

set local role authenticated;
select throws_ok($$ select public.scope_point_ids(pg_temp.pid('Post')) $$, '42501', null, 'the helper cannot be called from a browser');
reset role;

select * from finish();
rollback;
