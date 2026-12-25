-- Planning a piece from an AI app: quote checks, going back a step, changing the brief.
-- Numbers in brackets are the acceptance criteria of docs/specs/mcp-planning.md.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(115);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('b0000000-0000-4000-8000-00000000b0b0', 'bob@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'member');

create function pg_temp.sign_in(person text, client text default 'ai-1') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('role', 'authenticated',
      'sub', case person when 'alice' then 'a0000000-0000-4000-8000-00000000a11c' else 'b0000000-0000-4000-8000-00000000b0b0' end)::text, true),
    set_config('request.headers', jsonb_build_object('x-writ-client', client)::text, true)
$$;
create function pg_temp.pid(t text) returns uuid language sql security definer as $$ select id from public.pieces where title = t $$;
create function pg_temp.stage(t text) returns text language sql as $$ select stage from public.pieces where title = t $$;
create function pg_temp.sec(h text) returns uuid language sql as $$ select id from public.piece_sections where heading = h $$;

select pg_temp.sign_in('alice');
set local role authenticated;
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', t, 'Old topic'::text, 'old keyword'::text, null::uuid, 'Old goal'::text, ''::text, ''::text)
  from unnest(array['Blog', 'Post', 'Beats', 'Bare']) t;
reset role;
update public.pieces set recipe = recipe || '{"outline":{"mode":"free"},"sections":{"research":true,"brief":true},"research":{"enabled":true,"web_search":true,"review":true}}' where title = 'Blog';
update public.pieces set recipe = recipe || '{"outline":{"mode":"off"},"sections":{"research":false,"brief":false}}' where title = 'Post';
update public.pieces set recipe = recipe || '{"outline":{"mode":"beats","template":["Hook"]},"sections":{"research":false,"brief":false}}' where title = 'Beats';
update public.pieces set recipe = recipe || '{"contract":{"mode":"off"}}', stage = 'research' where title = 'Bare';
set local role authenticated;
update public.piece_contracts set core_question = 'Why?', expectations = '[{"id":"e1","text":"One"}]';
select public.confirm_contract(pg_temp.pid(t)) from unnest(array['Blog', 'Post', 'Beats']) t;

-- --- Quote checks ---

select public.add_research_findings(target_piece => pg_temp.pid('Blog'), findings => '[
  {"url":"https://a.example/x","statement":"Fact one","quote":"revenue grew 18 percent","source_type":"web"},
  {"url":"https://a.example/x","statement":"Fact two","quote":"revenue grew 18 percent","source_type":"web"},
  {"url":"https://b.example/y","statement":"Fact three","quote":"an invented passage","source_type":"web"}]'::jsonb);
create function pg_temp.item(s text) returns public.research_items language sql as $$ select r from public.research_items r where statement = s order by scope, created_at limit 1 $$;
create function pg_temp.checked(s text, link text, q text, result text) returns integer language sql as $$
  select public.save_quote_checks(pg_temp.pid('Blog'), jsonb_build_array(jsonb_build_object('item', (pg_temp.item(s)).id, 'url', link, 'quote', q, 'result', result))) $$;

select throws_ok($$ select pg_temp.checked('Fact one', 'https://a.example/x', 'revenue grew 18 percent', 'found') $$, '42501', null, '(2) a member cannot store a result');
update public.research_items set quote_status = 'verified', quote_check = 'found';
select is((select count(*)::integer from public.research_items where quote_status = 'verified'), 0, '(2) nor write one directly');
select throws_ok($$ update public.sources set url = 'https://mine.example/' where url = 'https://a.example/x' $$, 'P0001', 'the link of a source cannot be changed', '(2) nor point the source at another page');
select lives_ok($$ update public.sources set tags = array['x'] where url = 'https://a.example/x' $$, 'the rest of a source can change as before');

create temp table seen as select version from public.step_versions where piece_id = pg_temp.pid('Blog') and scope = 'research';
reset role;
select is(pg_temp.checked('Fact one', 'https://a.example/x', 'revenue grew 18 percent', 'found'), 1, '(1) the server stores a result');
select is((select count(*)::integer from public.research_items where quote_status = 'verified' and quote_check = 'found' and quote_checked_at is not null), 2, '(14) the same quote of the same source gets it too');
select is(pg_temp.checked('Fact three', 'https://b.example/y', 'other words', 'found'), 0, '(13) a quote that changed keeps no result');
select is(pg_temp.checked('Fact three', 'https://c.example/', 'an invented passage', 'found'), 0, '(13) nor one checked at another link');
select is(pg_temp.checked('Fact three', 'https://b.example/y', 'an invented passage', 'not_found'), 1, '(1) a quote that is not there');
select is((pg_temp.item('Fact three')).quote_status, 'unverified', '(1) stays unverified');
select is((select version from public.step_versions where piece_id = pg_temp.pid('Blog') and scope = 'research'), (select version from seen), '(15) a result is no change of the research');
select is(pg_temp.checked('Fact one', 'https://a.example/x', 'revenue grew 18 percent', 'page_unread'), 0, '(1) a page that cannot be read now');
select is((pg_temp.item('Fact one')).quote_status, 'verified', '(1) does not take away what was found before');
select is(pg_temp.checked('Fact one', 'https://a.example/x', 'revenue grew 18 percent', 'not_found'), 1, 'a found quote can be checked again');
select is((pg_temp.item('Fact one')).quote_status, 'unverified', 'and lose its mark when the words are gone');
select pg_temp.checked('Fact one', 'https://a.example/x', 'revenue grew 18 percent', 'found');
update public.research_items set quote_status = 'cited' where statement = 'Fact two';
update public.research_items set quote_check = null where statement = 'Fact two';
select pg_temp.checked('Fact two', 'https://a.example/x', 'revenue grew 18 percent', 'not_found');
select is((pg_temp.item('Fact two')).quote_status, 'cited', '(11) a cited quote is left alone');
select pg_temp.checked('Fact one', 'https://a.example/x', 'revenue grew 18 percent', 'found');

set local role authenticated;
create function pg_temp.fix(s text, q text, ok boolean default false) returns void language sql as $$ select public.correct_quote((pg_temp.item(s)).id, q, ok) $$;
select throws_like($$ select pg_temp.fix('Fact one', 'something else here') $$, '%checked in another way%', '(12) a verified quote cannot be corrected');
select throws_like($$ select pg_temp.fix('Fact two', 'something else here') $$, '%checked in another way%', '(12) nor a cited one');
select lives_ok($$ select pg_temp.fix('Fact three', ' the real passage ') $$, '(12) an unreviewed item takes a corrected quote');
select results_eq($$ select (x).quote, (x).quote_status, (x).quote_check from (select pg_temp.item('Fact three') x) y $$, $$ values ('the real passage', 'unverified', null::text) $$, '(12) which starts without a result');
select is((select detail - 'item' from public.piece_events where action = 'quote_corrected'), '{"from":"an invented passage","to":"the real passage"}'::jsonb, '(12) the history has both');
select public.review_item((pg_temp.item('Fact three')).id, 'approved');
select throws_ok($$ select pg_temp.fix('Fact three', 'another passage') $$, 'P0001', 'this item is approved', '(12) an approved item needs the yes');
select lives_ok($$ select pg_temp.fix('Fact three', 'another passage', true) $$, '(12) with it, the quote changes');
select is((pg_temp.item('Fact three')).status, 'approved', '(12) and the item stays approved');
select throws_like($$ select pg_temp.fix('Fact three', ' ', true) $$, '%1 to 2000 characters', 'an empty quote is refused');
select public.review_item((pg_temp.item('Fact three')).id, 'rejected');
select throws_ok($$ select pg_temp.fix('Fact three', 'yet another passage', true) $$, 'P0001', 'this item was rejected', '(12) a rejected item is refused');
select pg_temp.sign_in('alice', 'tab-1');
select public.acquire_lock(pg_temp.pid('Blog'), 'research', null, 'tab-1', 'person', false);
select public.review_item((pg_temp.item('Fact three')).id, 'approved');
select pg_temp.sign_in('alice');
select throws_like($$ select pg_temp.fix('Fact three', 'yet another passage', true) $$, 'edit_locked%', '(12) and nobody else may be editing the research');
select pg_temp.sign_in('bob');
select throws_ok($$ select public.correct_quote('00000000-0000-4000-8000-000000000001', 'x', true) $$, 'P0001', 'item not found', 'an unknown item');
reset role;
create temp table three as select (pg_temp.item('Fact three')).id;
grant select on three to authenticated;
set local role authenticated;
select throws_ok($$ select public.correct_quote((select id from three), 'mine', true) $$, 'P0001', 'item not found', 'and one of another company get the same answer');
reset role;
delete from public.edit_locks;

insert into public.cards (id, company_id, type, claim, citation, created_by) values ('ca000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'lesson', 'Own card', 'internal', 'a0000000-0000-4000-8000-00000000a11c');
create function pg_temp.own(state text, result text) returns void language sql as $$
  insert into public.research_items (company_id, piece_id, card_id, statement, quote, source_type, quote_status, quote_check)
    values ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.pid('Blog'), 'ca000000-0000-4000-8000-000000000001', 'Own card', 'x', 'card', state, result) $$;
set local role authenticated;
select pg_temp.sign_in('alice');
select throws_ok($$ select pg_temp.own('verified', null) $$, '42501', null, '(2) a member cannot add a card with a mark');
select throws_ok($$ select pg_temp.own('cited', 'found') $$, '42501', null, '(2) nor with a result');
select lives_ok($$ select pg_temp.own('cited', null) $$, 'a card without them is added as before');
reset role;
delete from public.research_items where source_type = 'card';

-- --- The rule for quotes (3): the same cases as in web.test.ts ---

select is(public.quote_in_text(x.q, x.t), x.want, '(3) ' || x.q || ' | ' || x.t) from (values
  ('Revenue grew 18%, a record', 'Revenue grew 18% , a record for us', true),
  ('the growth was 4', 'The growth was 4.5 percent', false),
  ('the growth was 4', 'The growth was 40 percent', false),
  ('the growth was 4', 'The growth was 4,000', false),
  ('the growth was 4', 'The growth was 4. Then it fell.', true),
  ('5 percent of all firms', '4.5 percent of all firms', false),
  ('art of the deal', 'the smart of the deal', false),
  ('grew fast in May', 'grewfast in May', false),
  ('-4 percent over the year', 'it grew 4 percent over the year', false),
  ('4 points in a single year', 'margin moved -4 points in a single year', false),
  ('it rose by .5 percent', 'it rose by 5 percent', false),
  ('5 percent of the total', 'only .5 percent of the total', false),
  ('the product can', 'the product can''t scale', false),
  ('we raised about 4', 'we raised about 4 000 dollars', false),
  ('"-4 percent over the year"', 'it grew 4 percent over the year', false),
  ('5 percent over the year', 'it moved -.5 percent over the year', false),
  ('4 percent over the year', 'it said "-4 percent over the year"', false),
  ('000 dollars were raised', '4 000 dollars were raised', false),
  ('margin moved -4 points', E'The margin moved \u22124 points.', true),
  ('the product can''t scale', E'They said ''the product can\u2019t scale'' twice', true),
  ('the product can scale', 'They said ''the product can scale'' twice', true),
  ('we counted in 2020', 'We counted in 2020 500 firms', true),
  ('the company''s own figures', 'the company ''s own figures', true),
  ('between 2020-2024 it fell', E'between 2020 \u2013 2024 it fell', true),
  (E'\u00e9lan vital was here', E'The \u00e9lan vital was here.', true),
  ('costs (all of them) + [tax] fell.*', 'the costs (all of them) + [tax] fell.*', true),
  ('too short', 'too short here', false)
) x(q, t, want);

select is(public.card_words(jsonb_populate_record(null::public.cards, jsonb_build_object('type', 'lesson', 'claim', x.c, 'detail', x.d))), x.d, 'a card keeps ' || x.d)
  from (values ('Growth was 4', 'Growth was 4 000 units'), ('We can', 'We can''t ship')) x(c, d);

-- --- Going back a step ---

set local role authenticated;
select pg_temp.sign_in('alice');
create function pg_temp.back(t text, s text) returns text language sql as $$ select public.reopen_step(pg_temp.pid(t), s) $$;
select throws_ok($$ select pg_temp.back('Blog', 'research') $$, 'P0001', 'the research is open already', '(24) an open step');
select throws_ok($$ select pg_temp.back('Blog', 'outline') $$, 'P0001', 'this piece is still at the research', '(24) a step that it has not reached');
select throws_ok($$ select pg_temp.back('Bare', 'scope') $$, 'P0001', 'this format has no scope step', '(24) a format without a scope');
select throws_ok($$ select pg_temp.back('Post', 'outline') $$, 'P0001', 'this format has no outline step', '(24) or without an outline');
select throws_ok($$ select pg_temp.back('Blog', 'writing') $$, 'P0001', 'step is scope, research or outline', 'another word');

select public.review_item(id, 'approved') from public.research_items where status = 'unreviewed';
select public.complete_piece_research(pg_temp.pid('Blog'));
select public.save_outline(pg_temp.pid('Blog'), '[{"heading":"A","expectation_ids":["e1"]},{"heading":"B"},{"heading":"C"}]'::jsonb);
select public.confirm_outline(pg_temp.pid('Blog'));
select public.use_piece_item((pg_temp.item('Fact one')).id, pg_temp.sec('A'));
select results_eq($$ select quote_status, quote_check, quote_checked_at is not null from public.research_items where scope = 'section' $$, $$ values ('verified', 'found', true) $$, '(14) a copy in a section keeps the result');
select public.use_piece_item((pg_temp.item('Fact three')).id, pg_temp.sec('B'));
select is((select quote_status from public.research_items where scope = 'section' and statement = 'Fact three'), 'unverified', '(14) and an unverified quote does not become cited');
update public.piece_sections set content = 'Two words' where heading = 'A';

select pg_temp.sign_in('alice', 'tab-1');
select public.acquire_lock(pg_temp.pid('Blog'), 'section', pg_temp.sec('A'), 'tab-1', 'person', false);
select pg_temp.sign_in('alice');
select throws_like($$ select pg_temp.back('Blog', 'scope') $$, 'edit_locked%this section%', '(23) not while somebody edits a section');
select is(pg_temp.stage('Blog'), 'writing', '(21) then nothing changed');
reset role; delete from public.edit_locks; set local role authenticated;
select pg_temp.sign_in('alice', 'tab-1');
select public.acquire_lock(pg_temp.pid('Blog'), 'final', null, 'tab-1', 'person', false);
select pg_temp.sign_in('alice');
select throws_like($$ select pg_temp.back('Blog', 'scope') $$, 'edit_locked%sign-off%', '(23) nor while somebody works on the sign-off');
reset role; delete from public.edit_locks; set local role authenticated;
select is(pg_temp.back('Blog', 'scope'), 'contract', '(21) from writing to the scope in one go');
select is((select confirmed_at from public.piece_contracts where piece_id = pg_temp.pid('Blog')), null, '(21) the scope is open');
select is((select outline_confirmed_at from public.pieces where title = 'Blog'), null, '(21) and so is the outline');
select is((select content from public.piece_sections where heading = 'A'), 'Two words', '(20) the text stays');
select is((select count(*)::integer from public.piece_events where piece_id = pg_temp.pid('Blog') and action in ('outline_reopened', 'contract_reopened')), 2, '(21) the history has both steps');
select public.confirm_contract(pg_temp.pid('Blog'));
select public.complete_piece_research(pg_temp.pid('Blog'));

-- --- Leaving sections out of an outline ---

create function pg_temp.keep(h text, gone boolean) returns void language sql as $$
  select public.save_outline(pg_temp.pid('Blog'), jsonb_build_array(jsonb_build_object('id', pg_temp.sec(h), 'heading', h)), gone) $$;
select throws_like($$ select pg_temp.keep('C', false) $$, '%deleted for good: "A" (2 words, 1 research items), "B" (0 words, 1 research items)', '(26) sections with text or research are not lost without a word');
select is((select count(*)::integer from public.piece_sections where piece_id = pg_temp.pid('Blog')), 3, '(26) nothing was saved');
select lives_ok($$ select public.save_outline(pg_temp.pid('Blog'), (select jsonb_agg(jsonb_build_object('id', id, 'heading', heading)) from public.piece_sections where heading in ('A', 'B')), false) $$, '(26) an empty section can go');
reset role; delete from public.edit_locks; set local role authenticated;
select pg_temp.sign_in('alice', 'tab-1');
select public.acquire_lock(pg_temp.pid('Blog'), 'section', pg_temp.sec('A'), 'tab-1', 'person', false);
select pg_temp.sign_in('alice');
select throws_like($$ select pg_temp.keep('B', true) $$, 'edit_locked%', '(26) nor one that somebody is editing, also with the yes');
reset role; delete from public.edit_locks; set local role authenticated;
select lives_ok($$ select pg_temp.keep('B', true) $$, '(26) with the yes it is deleted');
select is((select count(*)::integer from public.research_items where scope = 'section' and statement = 'Fact one'), 0, 'with its research');
select lives_ok($$ select public.save_outline(pg_temp.pid('Blog'), '[{"heading":"New"}]'::jsonb) $$, 'the web app''s call works as before');

-- --- A format without an outline step ---

select public.complete_piece_research(pg_temp.pid('Post'));
select is(pg_temp.stage('Post'), 'writing', 'a post goes straight to writing');
select is(pg_temp.back('Post', 'research'), 'research', 'without text it can go back');
select public.complete_piece_research(pg_temp.pid('Post'));
update public.piece_sections set content = 'Text' where piece_id = pg_temp.pid('Post');
select throws_like($$ select pg_temp.back('Post', 'scope') $$, 'this piece has text, and its format has no outline%', '(24) with text it cannot');
select public.complete_piece_research(pg_temp.pid('Beats'));
select public.save_outline(pg_temp.pid('Beats'), '[{"heading":"x","structure":[{"name":"Hook","note":"a line"}]}]'::jsonb, false);
select public.confirm_outline(pg_temp.pid('Beats'));
update public.piece_sections set content = 'Post text' where piece_id = pg_temp.pid('Beats');
select is(pg_temp.back('Beats', 'research'), 'research', 'a post with beats goes back, also with text');
select results_eq($$ select content, structure -> 0 ->> 'note' from public.piece_sections where piece_id = pg_temp.pid('Beats') $$, $$ values ('Post text', 'a line') $$, 'and keeps its text and beats');

-- --- The brief ---

create function pg_temp.brief(t text, c jsonb) returns text[] language sql as $$ select public.update_brief(pg_temp.pid(t), c) $$;
select is(pg_temp.brief('Blog', '{"goal":" New goal ","audience":"Buyers","topic":"Old topic","offer":"A trial"}'), array['audience', 'goal', 'offer'], '(29, 35) only what differs is changed');
select results_eq($$ select topic, goal, audience_notes, primary_keyword, brief_extra from public.pieces where title = 'Blog' $$, $$ values ('Old topic', 'New goal', 'Buyers', 'old keyword', '{"offer":"A trial"}'::jsonb) $$, '(29) the rest stays');
select is((select detail -> 'goal' from public.piece_events where action = 'brief_changed'), '{"from":"Old goal","to":"New goal"}'::jsonb, '(35) the history has the old and the new text');
select is(pg_temp.brief('Blog', '{"goal":"New goal"}'), '{}'::text[], '(35) nothing differs');
select is((select count(*)::integer from public.piece_events where action = 'brief_changed'), 1, '(35) so nothing is recorded');
select is(pg_temp.brief('Blog', '{"keyword":"","offer":""}'), array['keyword', 'offer'], '(29) a field can be cleared');
select is((select brief_extra from public.pieces where title = 'Blog'), '{}'::jsonb, '(29) an extra field too');
select throws_ok($$ select pg_temp.brief('Blog', '{"title":" "}') $$, 'P0001', 'the title cannot be empty', '(29) but not the title');
select throws_ok($$ select pg_temp.brief('Blog', '{"topic":null}') $$, 'P0001', 'the topic cannot be empty', '(29) nor the topic');
select throws_like($$ select pg_temp.brief('Blog', jsonb_build_object('title', repeat('x', 201))) $$, '%at most 200 characters', '(30) a long title');
select throws_like($$ select pg_temp.brief('Blog', jsonb_build_object('cta', repeat('x', 501))) $$, '%at most 500 characters', '(30) a long extra field');
select throws_ok($$ select pg_temp.brief('Blog', '{"stage":"done"}') $$, 'P0001', 'the brief has no field "stage"', 'no other field');
select pg_temp.sign_in('alice', 'tab-1');
select public.acquire_lock(pg_temp.pid('Blog'), 'scope', null, 'tab-1', 'person', false);
select pg_temp.sign_in('alice');
select throws_like($$ select pg_temp.brief('Blog', '{"goal":"X","keyword":"y"}') $$, 'edit_locked%', '(34) somebody edits the scope');
select is((select primary_keyword from public.pieces where title = 'Blog'), '', '(34) then no field is saved');
select lives_ok($$ select pg_temp.brief('Blog', '{"keyword":"y"}') $$, '(34) the keyword belongs to the outline');
select public.confirm_outline(pg_temp.pid('Blog'));
select throws_like($$ select pg_temp.brief('Blog', '{"goal":"Z"}') $$, 'the outline is confirmed%', '(31) not while the outline is confirmed');
select is(pg_temp.brief('Post', '{"title":"Post 2"}'), array['title'], '(31) a format without an outline can change until sign-off');
select is((select heading from public.piece_sections where piece_id = pg_temp.pid('Post 2')), 'Post 2', '(33) and the heading follows the title');
update public.piece_sections set heading = 'Own heading' where piece_id = pg_temp.pid('Post 2');
select pg_temp.brief('Post 2', '{"title":"Post 3"}');
select is((select heading from public.piece_sections where piece_id = pg_temp.pid('Post 3')), 'Own heading', '(33) unless it was another');

reset role;
delete from public.edit_locks;
update public.pieces set stage = 'done' where title in ('Post 3', 'Blog');
select throws_like($$ select pg_temp.checked('Fact one', 'https://a.example/x', 'revenue grew 18 percent', 'found') $$, '%signed off%', '(16) a signed-off piece gets no result');
set local role authenticated;
select throws_ok($$ select pg_temp.back('Post 3', 'research') $$, 'P0001', 'this piece is signed off', '(24) nor does it go back');
select throws_ok($$ select pg_temp.brief('Post 3', '{"goal":"x"}') $$, 'P0001', 'this piece is signed off', '(32) nor change its brief');
select pg_temp.sign_in('bob');
select throws_ok($$ select pg_temp.back('Beats', 'scope') $$, 'P0001', 'piece not found', 'a person from outside cannot go back');
select throws_ok($$ select pg_temp.brief('Beats', '{"goal":"x"}') $$, 'P0001', 'piece not found', 'nor change the brief');
reset role;
select is((select count(*)::integer from pg_proc p, unnest(array['anon', 'authenticated']) who where p.pronamespace = 'public'::regnamespace
  and p.proname in ('save_quote_checks', 'quote_form', 'quote_in_text', 'carry_items') and has_function_privilege(who, p.oid, 'execute')), 0, '(2) the helpers cannot be called from outside');
select is((select count(*)::integer from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('correct_quote', 'reopen_step', 'update_brief', 'save_outline') and has_function_privilege('anon', p.oid, 'execute')), 0, 'and the rest not without signing in');
select is((select count(*)::integer from pg_proc where proname = 'save_outline'), 1, 'there is one save_outline, so an older server works');

select * from finish();
rollback;
