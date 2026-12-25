-- A source that the writer agreed to can be added while a section is being written, and lands where the draft and the checks look.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(23);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('b0000000-0000-4000-8000-00000000b0b0', 'bob@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'member');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', t, ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text)
  from unnest(array['Blog', 'Case study', 'Post']) t;
reset role;

-- A blog has research for each section. A case study has several sections, and none of its own; it has no web search. A post is one section.
update public.pieces set stage = 'writing', recipe = recipe || '{"sections":{"research":true,"brief":true},"outline":{"mode":"free","template":[]}}' where title = 'Blog';
update public.pieces set stage = 'writing', recipe = recipe || '{"sections":{"research":false,"brief":true},"outline":{"mode":"fixed","template":["One"]},"research":{"enabled":true,"web_search":false,"manual":true,"review":true}}' where title = 'Case study';
update public.pieces set stage = 'writing', recipe = recipe || '{"sections":{"research":false,"brief":false},"outline":{"mode":"beats","template":["Hook"]},"research":{"enabled":true,"web_search":false,"manual":true,"review":true}}' where title = 'Post';
update public.piece_contracts set core_question = 'Why?' where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a'; -- a changed scope is open again, so it is confirmed after that
update public.piece_contracts set confirmed_at = now() where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a';
insert into public.piece_sections (id, company_id, piece_id, position, heading, content, status)
  select ('5' || row_number() over (order by title) || '000000-0000-4000-8000-000000000001')::uuid, company_id, id, 1, 'One', 'Text', 'writing' from public.pieces where title in ('Blog', 'Case study', 'Post');

create function pg_temp.piece(t text) returns uuid language sql as $$ select id from public.pieces where title = t $$;
create function pg_temp.sec(t text) returns uuid language sql as $$ select id from public.piece_sections where piece_id = pg_temp.piece(t) $$;
create function pg_temp.add(t text, in_section boolean, ok boolean, what text default 'Costs fell.') returns jsonb language sql as $$
  select public.add_research_findings(target_piece => pg_temp.piece(t), target_section => case when in_section then pg_temp.sec(t) end, approved => ok,
    findings => jsonb_build_array(jsonb_build_object('url', 'https://a.example/x', 'title', 'A', 'statement', what, 'quote', 'fell', 'source_type', 'web'))) $$;
create function pg_temp.where_is(t text) returns text language sql as $$
  select string_agg(scope || ' ' || status, ', ' order by scope) from public.research_items where piece_id = pg_temp.piece(t) $$;

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;

-- --- As before, without the writer's yes ---

select throws_like($$ select pg_temp.add('Blog', true, false) $$, 'this section''s research is already finished', 'a section being written takes no unseen source');
select throws_like($$ select pg_temp.add('Case study', true, false) $$, 'research by search is switched off%', 'a format without web search takes none either');
select is((select count(*)::integer from public.research_items where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a'), 0, 'nothing was saved');

-- --- With it ---

select lives_ok($$ select pg_temp.add('Blog', true, true) $$, 'a section being written takes a source that the writer agreed to');
select is(pg_temp.where_is('Blog'), 'section approved', 'a blog keeps it with the section');
select lives_ok($$ select pg_temp.add('Case study', true, true) $$, 'also in a format without web search');
select is(pg_temp.where_is('Case study'), 'piece approved, section approved', 'a case study keeps it with the piece and the section');
select lives_ok($$ select pg_temp.add('Post', true, true) $$, 'and in a post');
select is(pg_temp.where_is('Post'), 'piece approved', 'a post keeps it with the piece');
select is((select array_agg(distinct reviewed_by) from public.research_items where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a'), array['a0000000-0000-4000-8000-00000000a11c'::uuid], 'approved in the writer''s name');
select is((select count(*)::integer from public.piece_events where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and action = 'research_approved' and detail ->> 'from' = 'late_source'), 3, 'and each is in the history once');
select is((select count(*)::integer from public.sources where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a'), 1, 'the same address is one source');
select lives_ok($$ select pg_temp.add('Case study', true, true) $$, 'the same source again is no error');
select is(pg_temp.where_is('Case study'), 'piece approved, section approved', 'and is not added twice');
select is((pg_temp.add('Case study', true, true, 'Two.') ->> 'added')::integer, 1, 'a finding counts once, also when it is kept in two places');

-- --- Limits ---

select throws_like($$ select pg_temp.add('Blog', false, true) $$, 'piece-level research is finished', 'without a section, the piece''s closed research stays closed');
select public.complete_section(pg_temp.sec('Blog'));
select throws_like($$ select pg_temp.add('Blog', true, true) $$, 'this section is marked as written%', 'a written section must be opened first');
reset role;
update public.pieces set stage = 'done' where title = 'Post';
set local role authenticated;
select throws_like($$ select pg_temp.add('Post', true, true) $$, 'this piece is not being written', 'a signed-off piece takes none');
reset role;
update public.pieces set stage = 'research' where title = 'Case study';
set local role authenticated;
select lives_ok($$ select pg_temp.add('Case study', false, true, 'Three.') $$, 'at the research step, a link of the writer is taken without web search');
reset role;
-- One kind of source is always on, so another one takes its place.
update public.pieces set recipe = recipe || '{"research":{"enabled":true,"web_search":false,"cards":true,"manual":false,"review":true}}' where title = 'Case study';
set local role authenticated;
select throws_like($$ select pg_temp.add('Case study', false, true, 'Four.') $$, 'research by search is switched off%', 'but not when the format takes no sources of the writer');

reset role;
select set_config('test.piece', pg_temp.piece('Blog')::text, true);
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-00000000b0b0","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$ select public.add_research_findings(target_piece => current_setting('test.piece')::uuid, findings => '[{}]', approved => true) $$, 'piece not found', 'someone from outside the company can add nothing');
reset role;
select ok(not has_function_privilege('anon', 'public.add_research_findings(uuid, jsonb, uuid, boolean, boolean, boolean)', 'execute'), 'nor can someone who is not signed in');
select is((select count(*)::integer from pg_proc where proname = 'add_research_findings'), 1, 'there is one version, so an older call fits only this');

select * from finish();
rollback;
