-- The company's knowledge from an AI app: sources in the library, own cards and sources as research, and the name of the app.
-- Numbers in brackets are the acceptance criteria of docs/specs/mcp-knowledge.md.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(77);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('b0000000-0000-4000-8000-00000000b0b0', 'bob@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', 'b0000000-0000-4000-8000-00000000b0b0', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'member'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-00000000b0b0', 'member');
insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_name, client_type, token_endpoint_auth_method) values
  ('0a000000-0000-4000-8000-000000000001', 'manual', 'https://example.com/cb', 'authorization_code', 'Antigravity', 'confidential', 'client_secret_post');

create function pg_temp.sign_in(person text, app text default null) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('role', 'authenticated', 'client_id', app,
    'sub', case person when 'alice' then 'a0000000-0000-4000-8000-00000000a11c' else 'b0000000-0000-4000-8000-00000000b0b0' end))::text, true)
$$;
create function pg_temp.lib(link text, title text default 'A page', body text default repeat('Costs fell a lot. ', 20),
                            tags text[] default '{}', again boolean default false) returns jsonb language sql as $$
  select public.add_library_source('aaaaaaaa-0000-4000-8000-00000000000a', link, title, '2026', body, tags, again)
$$;

-- --- The library ---

select pg_temp.sign_in('alice', '0a000000-0000-4000-8000-000000000001');
set local role authenticated;

select throws_ok($$ insert into public.sources (company_id, title, origin) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'X', 'paste') $$,
  '42501', null, '(11) a member cannot insert a source directly');
select is(pg_temp.lib('https://Example.com', tags => array['#Costs', 'costs', ' Q3 ', '']) ->> 'existed', 'false', '(8) a link is added');
select results_eq($$ select title, published, origin, in_library, tags, app_name, created_by from public.sources $$,
  $$ values ('A page', '2026', 'url', true, array['costs', 'q3'], 'Antigravity', 'a0000000-0000-4000-8000-00000000a11c'::uuid) $$,
  '(8, 30) with its details, clean tags and the name of the app');
select is(pg_temp.lib('https://example.com/', body => repeat('Other words. ', 30)) - 'source_id',
  '{"existed": true, "was_in_library": true, "text_saved": false}'::jsonb, '(10) the standard form is the same link');
select is((select count(*)::integer from public.sources), 1, '(10) so it is not added twice');
select ok((select snapshot like 'Costs fell%' from public.sources), '(10) and the saved text stays');
select is(pg_temp.lib('https://example.com', body => repeat('Other words. ', 30), again => true) ->> 'text_saved', 'true', '(10) unless it is asked for');
select ok((select snapshot like 'Other words%' from public.sources), '(10) then it is replaced');
select is(pg_temp.lib('https://example.com/Path') ->> 'existed', 'false', '(10) another page of the site is another link');
select is(pg_temp.lib('https://example.com/path') ->> 'existed', 'false', '(10) and capitals count in the path');
select is(pg_temp.lib(null, 'Notes') ->> 'existed', 'false', '(9) a text needs no link');
select is((select origin from public.sources where title = 'Notes'), 'paste', '(9) and is marked as pasted');
select throws_like($$ select pg_temp.lib(null, ' ') $$, '%needs a title', '(9) but it needs a title');
select throws_like($$ select pg_temp.lib('https://a.example/s', body => repeat('x', 199)) $$, '%200 to 300000 characters', '(9) a short text is refused');
select throws_like($$ select pg_temp.lib('https://a.example/s', body => repeat('x', 300001)) $$, '%200 to 300000 characters', '(8) and a very long one');
select throws_like($$ select pg_temp.lib('https://a.example/s', body => null) $$, 'the source needs its text', '(8) and none');
select throws_like($$ select pg_temp.lib('ftp://a.example/s') $$, '%http(s) address', 'only web links');
select throws_like($$ select pg_temp.lib('https://known.example@other.example/') $$, '%user name', 'and none that hides its site');
select throws_like($$ select pg_temp.lib(null, E'\n', repeat(E'\n', 250)) $$, '%needs a title', '(9) empty lines are no title');
select throws_like($$ select pg_temp.lib(null, 'T', repeat(E'\n', 250)) $$, 'the source needs its text', '(9) and no text');
select pg_temp.lib('https://example.com/', tags => array(select 't' || i from generate_series(1, 12) i));
select is((select tags from public.sources where url = 'https://Example.com'), array['costs', 'q3', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8'], 'tags are added up to 10');

reset role;
insert into public.sources (id, company_id, url, title, origin, app_name) values
  ('50000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'https://found.example/x', 'https://found.example/x', 'search', null);
set local role authenticated;
select is(pg_temp.lib('https://FOUND.example/x', 'Found page') - 'source_id',
  '{"existed": true, "was_in_library": false, "text_saved": true}'::jsonb, '(10) a source from a search goes into the library');
select results_eq($$ select title, in_library, snapshot is not null from public.sources where url = 'https://found.example/x' $$,
  $$ values ('Found page', true, true) $$, '(10) and gets its text and title');

-- Research can have saved the other form of a link that is in the library.
reset role;
insert into public.sources (company_id, url, title, origin) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'https://example.com', 'Twin', 'search');
set local role authenticated;
select is(pg_temp.lib('https://example.com') ->> 'was_in_library', 'true', '(10) the one in the library is used');
select is((select in_library from public.sources where title = 'Twin'), false, '(10) and the page is not in it twice');

select pg_temp.sign_in('bob');
select throws_like($$ select pg_temp.lib('https://b.example/') $$, 'not a member of this company', '(11) someone from outside can add none');
select is((select count(*)::integer from public.search_material('bbbbbbbb-0000-4000-8000-00000000000b', 'costs words')), 0, '(17) and finds none in their own company');
select throws_like($$ select * from public.search_material('aaaaaaaa-0000-4000-8000-00000000000a', 'costs') $$, 'not allowed', '(17) nor may they search in this one');
reset role;
select ok(not has_function_privilege('anon', 'public.add_library_source(uuid, text, text, text, text, text[], boolean)', 'execute'), '(11) nor can someone who is not signed in');

-- --- The name of the app ---

select pg_temp.sign_in('alice', '0a000000-0000-4000-8000-000000000001');
set local role authenticated;
insert into public.cards (id, company_id, type, claim, detail, citation, created_by, app_name) values
  ('ca000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'lesson', 'Pilots fail without an owner.',
   'Pilots fail without an owner: three of ours did.', 'internal', 'a0000000-0000-4000-8000-00000000a11c', 'Made up');
insert into public.voice_memory (company_id, rule, created_by, app_name) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Never say leverage.', 'a0000000-0000-4000-8000-00000000a11c', 'Made up');
select is((select app_name from public.cards), 'Antigravity', '(30) a card keeps the app of the sign-in, not a name from the caller');
select is((select app_name from public.voice_memory), 'Antigravity', '(30) so does a voice rule');
select pg_temp.sign_in('alice');
update public.cards set app_name = 'Changed', tags = array['pilot'];
select results_eq($$ select app_name, tags from public.cards $$, $$ values ('Antigravity', array['pilot']) $$, '(30) and a later change does not touch it');
insert into public.cards (id, company_id, type, claim, detail, value, unit, period, sample_size, citation, created_by, app_name) values
  ('ca000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', 'data_point', 'Setup time fell', 'Measured by support.',
   '42', 'percent', 'Q3 2026', '120 customers', 'public', 'a0000000-0000-4000-8000-00000000a11c', 'Made up');
select is((select app_name from public.cards where type = 'data_point'), null, '(30) one from the web app has none');

-- --- Own material as research ---

select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', t, ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text)
  from unnest(array['Main', 'Auto', 'Late']) t;
reset role;
insert into public.cards (id, company_id, type, claim, citation, created_by) values
  ('cb000000-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-00000000000b', 'lesson', 'Secret of B', 'public', 'b0000000-0000-4000-8000-00000000b0b0');
insert into public.sources (id, company_id, title, origin, in_library, snapshot) values
  ('5b000000-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-00000000000b', 'B', 'paste', true, 'Text of B'),
  ('50000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Quotes', 'paste', true,
   E'Intro.\n\nThe team\u2019s \u201csetup  time\u201d fell\u00a0by half \u2013 in one quarter. Short one.'),
  ('50000000-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Not kept', 'paste', false, 'Text');
update public.piece_contracts set core_question = 'Why?' where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a'; -- a changed scope is open again
update public.piece_contracts set confirmed_at = now() where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
-- No web search in any of them (21).
update public.pieces set stage = 'research', recipe = jsonb_set(recipe, '{research,web_search}', 'false') where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
update public.pieces set recipe = jsonb_set(recipe, '{research,review}', 'false') where title = 'Auto';
update public.pieces set stage = 'writing', recipe = recipe || '{"sections":{"research":false,"brief":true},"outline":{"mode":"fixed","template":["One"]}}' where title = 'Late';
insert into public.piece_sections (id, company_id, piece_id, position, heading, content, status)
  select '51000000-0000-4000-8000-000000000001', company_id, id, 1, 'One', 'Text', 'writing' from public.pieces where title = 'Late';

create function pg_temp.piece(t text) returns uuid language sql as $$ select id from public.pieces where title = t $$;
create function pg_temp.add(t text, finding jsonb, ok boolean default false) returns jsonb language sql as $$
  select public.add_research_findings(target_piece => pg_temp.piece(t), findings => case jsonb_typeof(finding) when 'array' then finding else jsonb_build_array(finding) end,
    target_section => case when t = 'Late' then '51000000-0000-4000-8000-000000000001'::uuid end, approved => ok) $$;
create function pg_temp.quoted(q text) returns jsonb language sql as $$
  select jsonb_build_object('source_id', '50000000-0000-4000-8000-000000000002', 'statement', 'Said: ' || q, 'quote', q, 'source_type', 'data', 'secondary', true) $$;
create function pg_temp.status_of(q text) returns text language sql as $$
  select quote_status from public.research_items where statement = btrim('Said: ' || q) $$;

select pg_temp.sign_in('alice');
set local role authenticated;

select throws_like($$ select pg_temp.add('Main', '{"card_id":"ca000000-0000-4000-8000-000000000001","url":"https://a.example/"}') $$, '%exactly one of%', '(18) not a card and a link');
select throws_like($$ select pg_temp.add('Main', '{"card_id":"ca000000-0000-4000-8000-000000000001","source_id":"50000000-0000-4000-8000-000000000002"}') $$, '%exactly one of%', '(18) nor a card and a source');
select throws_like($$ select pg_temp.add('Main', '{"url":"https://a.example/","statement":"X","source_type":"web"}') $$, 'research by search is switched off%', '(18) a link still needs web search');
select throws_like($$ select pg_temp.add('Main', '{"source_id":"50000000-0000-4000-8000-000000000003","statement":"X","source_type":"web"}') $$, '%not in the library%', '(18) a source has to be in the library');
select throws_like($$ select pg_temp.add('Main', '{"source_id":"50000000-0000-4000-8000-000000000002","source_type":"web"}') $$, '%needs a statement%', '(18) and needs a statement');
select throws_like($$ select pg_temp.add('Main', '{"source_id":"50000000-0000-4000-8000-000000000002","statement":"X","source_type":"card"}') $$, 'source_type must be%', '(18) and a type');
select throws_like($$ select pg_temp.add('Main', '{"card_id":"cb000000-0000-4000-8000-000000000001"}') $$, 'card not found', '(24) a card of another company is refused');
select throws_like($$ select pg_temp.add('Main', '{"card_id":"cb000000-0000-4000-8000-000000000009"}') $$, 'card not found', '(24) as one that does not exist');
select throws_like($$ select pg_temp.add('Main', '{"card_id":"nonsense"}') $$, 'card not found', '(24) or is no id');
select throws_like($$ select pg_temp.add('Main', '{"source_id":"5b000000-0000-4000-8000-000000000001","statement":"X","source_type":"web"}') $$, 'source not found', '(24) a source of another company is refused');
select throws_like($$ select pg_temp.add('Main', '{"source_id":"5b000000-0000-4000-8000-000000000009","statement":"X","source_type":"web"}') $$, 'source not found', '(24) as one that does not exist');
select is((select count(*)::integer from public.research_items), 0, 'nothing was saved by these');

select is(pg_temp.add('Main', '[{"card_id":"ca000000-0000-4000-8000-000000000001","statement":"Other words","quote":"Other","source_type":"web","secondary":true},{"card_id":"CA000000-0000-4000-8000-000000000002"}]') ->> 'added',
  '2', '(21) cards go in without web search');
select results_eq($$ select statement, quote, source_type, secondary, status, source_id from public.research_items order by statement $$,
  $$ values ('Pilots fail without an owner.', 'three of ours did.', 'card', false, 'unreviewed', null::uuid),
            ('Setup time fell', '42 percent, Q3 2026, sample: 120 customers. Measured by support.', 'card', false, 'unreviewed', null) $$,
  '(18, 19, 22) with the words of the card only, and unreviewed');
select results_eq($$ select r ->> 'added', r -> 'item_ids', r -> 'already_there' -> 0 ->> 'card_id', r -> 'already_there' -> 0 ->> 'status'
    from pg_temp.add('Main', '{"card_id":"ca000000-0000-4000-8000-000000000001"}') r $$,
  $$ values ('0', '[]'::jsonb, 'ca000000-0000-4000-8000-000000000001', 'unreviewed') $$, '(23) a card that is there is reported');
select is((select count(*)::integer from public.research_items), 2, '(23) and not added again');
select public.review_item((select id from public.research_items where statement like 'Pilots%'), 'rejected');
select is(pg_temp.add('Main', '{"card_id":"ca000000-0000-4000-8000-000000000001"}') -> 'already_there' -> 0 ->> 'status', 'rejected', '(23) also when the writer rejected it');
select is(pg_temp.add('Main', '{"card_id":"ca000000-0000-4000-8000-000000000001"}', true) ->> 'added', '1', '(22) with the writer''s yes it counts');
select results_eq($$ select status, reviewed_by from public.research_items where statement like 'Pilots%' $$,
  $$ values ('approved', 'a0000000-0000-4000-8000-00000000a11c'::uuid) $$, '(22) and is approved, still once');

select lives_ok($$ select pg_temp.add('Main', jsonb_build_array(pg_temp.quoted('THE TEAM''S "setup time" fell by half - in one quarter.'),
  pg_temp.quoted('fell by a third in one quarter'), pg_temp.quoted('Short one.'), pg_temp.quoted(''))) $$, '(21) library sources go in without web search');
select is(pg_temp.status_of('THE TEAM''S "setup time" fell by half - in one quarter.'), 'verified', '(20) capitals, spaces, marks and dashes do not count');
select is(pg_temp.status_of('fell by a third in one quarter'), 'unverified', '(20) other words do');
select is(pg_temp.status_of('Short one.'), 'unverified', '(20) a short quote is never verified');
select is(pg_temp.status_of(''), 'unverified', '(20) nor is an empty one');
select results_eq($$ select distinct source_type, secondary, status, source_id from public.research_items where source_type <> 'card' $$,
  $$ values ('data', true, 'unreviewed', '50000000-0000-4000-8000-000000000002'::uuid) $$, '(18, 22) the type and the mark are kept');

select lives_ok($$ select pg_temp.add('Auto', '{"card_id":"ca000000-0000-4000-8000-000000000001"}') $$, '(22) a card goes into a format without review');
select is((select status from public.research_items where piece_id = pg_temp.piece('Auto')), 'approved', '(22) and is approved there');

select throws_like($$ select pg_temp.add('Late', '{"card_id":"ca000000-0000-4000-8000-000000000001"}') $$, 'section research is switched off%', '(22) a section being written takes no unseen card');
select is(pg_temp.add('Late', '{"card_id":"ca000000-0000-4000-8000-000000000001"}', true) ->> 'added', '1', '(22) but one that the writer agreed to');
select is((select string_agg(scope || ' ' || status, ', ' order by scope) from public.research_items where piece_id = pg_temp.piece('Late')),
  'piece approved, section approved', '(22) which lands where the draft and the checks look');
select is(pg_temp.add('Late', '{"card_id":"ca000000-0000-4000-8000-000000000001"}', true) ->> 'added', '0', '(23) once');

reset role;
update public.pieces set recipe = jsonb_set(jsonb_set(recipe, '{research,cards}', 'false'), '{research,library}', 'false') where title = 'Main';
set local role authenticated;
select throws_like($$ select pg_temp.add('Main', '{"card_id":"ca000000-0000-4000-8000-000000000002"}') $$, '%cards are switched off%', '(21) cards have their own switch');
select throws_like($$ select pg_temp.add('Main', pg_temp.quoted('x')) $$, '%library is switched off%', '(21) and so has the library');
reset role;
update public.pieces set recipe = jsonb_set(recipe, '{research,web_search}', 'true') where title = 'Main';
set local role authenticated;
select is(pg_temp.add('Main', '{"url":"https://new.example/","title":"New","statement":"A fact","quote":"a fact","source_type":"web"}') ->> 'new_sources', '1', '(18) a link works as before');
select throws_like($$ select pg_temp.add('Main', '{"url":"nope","statement":"A fact","source_type":"web"}') $$, '%valid http(s) url%', '(18) and is checked as before');

reset role;
select is((select count(*)::integer from pg_proc where proname = 'add_research_findings'), 1, 'there is one version, so an older server works');
select is((select count(*)::integer from pg_proc p, unnest(array['anon', 'authenticated']) who where p.pronamespace = 'public'::regnamespace
  and p.proname in ('note_row_app', 'standard_url', 'plain_text', 'quote_in_text', 'card_words') and has_function_privilege(who, p.oid, 'execute')), 0, 'the helpers cannot be called from outside');

-- --- What a card's words become ---

select is(public.card_words(jsonb_populate_record(null::public.cards, x.card)), x.want, x.why) from (values
  ('{"type":"lesson","claim":"Costs fell 4","detail":"Costs fell 40 percent"}'::jsonb, 'Costs fell 40 percent', 'a longer number is not a repeated claim'),
  ('{"type":"lesson","claim":"Growth was 4","detail":"Growth was 4.5 percent"}', 'Growth was 4.5 percent', 'nor is one with a decimal'),
  ('{"type":"lesson","claim":"We saved 1","detail":"We saved 1,000 hours"}', 'We saved 1,000 hours', 'or a thousands mark'),
  ('{"type":"lesson","claim":"Costs fell.","detail":"Costs fell, because of X"}', 'because of X', 'the end mark of the claim does not count'),
  ('{"type":"lesson","claim":"Costs fell","detail":"costs fell."}', '', '(19) a detail that only repeats the claim is dropped'),
  ('{"type":"lesson","claim":"Growth","detail":"Growth -5%"}', '-5%', 'a minus sign stays'),
  ('{"type":"data_point","claim":"Growth","detail":"","value":"5%"}', '5%', '(19) a data point can have only a value')
) x(card, want, why);

select * from finish();
rollback;
