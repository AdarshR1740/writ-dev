-- Finishing a piece from an AI app: the history names the app, its drafts are recorded, and sign-off covers exactly the text shown.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(26);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('b0000000-0000-4000-8000-00000000b0b0', 'bob@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'editor');
insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_name, client_type, token_endpoint_auth_method, deleted_at) values
  ('0a000000-0000-4000-8000-000000000001', 'manual', 'https://example.com/cb', 'authorization_code', 'ChatGPT', 'confidential', 'client_secret_post', null),
  ('0a000000-0000-4000-8000-000000000002', 'dynamic', 'https://example.com/cb', 'authorization_code', 'Claude', 'confidential', 'client_secret_post', null);

create function pg_temp.sign_in(who text, app text, client text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub', who, 'role', 'authenticated', 'client_id', app))::text, true),
         set_config('request.headers', jsonb_build_object('x-writ-client', client)::text, true);
$$;
create function pg_temp.piece(t text) returns uuid language sql as $$ select id from public.pieces where title = t $$;
create function pg_temp.drafts(t text) returns integer language sql as $$
  select count(*)::integer from public.piece_events where piece_id = pg_temp.piece(t) and action = 'section_ai_drafted' $$;

select pg_temp.sign_in('a0000000-0000-4000-8000-00000000a11c', null, 'tab-a');
set local role authenticated;
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'By app', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'By hand', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
reset role;
insert into public.piece_sections (id, company_id, piece_id, position, heading, content, status) values
  ('51000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.piece('By app'), 1, 'One', 'Text', 'writing'),
  ('51000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.piece('By hand'), 1, 'One', 'Text', 'writing');
update public.pieces set stage = 'writing', recipe = '{"checks":{"contract":false,"customer_approval":false},"signoff":{"required":true}}'::jsonb
  where title in ('By app', 'By hand');

-- --- An app's drafts are recorded ---

select pg_temp.sign_in('a0000000-0000-4000-8000-00000000a11c', '0a000000-0000-4000-8000-000000000001', 'ai-1');
set local role authenticated;
update public.piece_sections set ai_draft = 'Text', content = 'Text' where id = '51000000-0000-4000-8000-000000000001';
select is((select detail ->> 'app' from public.piece_events where piece_id = pg_temp.piece('By app') and action = 'section_ai_drafted'), 'ChatGPT', 'a draft saved through an app is in the history, with the app');
update public.piece_sections set ai_draft = 'Text', content = 'Text 2' where id = '51000000-0000-4000-8000-000000000001';
select is(pg_temp.drafts('By app'), 1, 'the same draft again is not a new entry');

select pg_temp.sign_in('a0000000-0000-4000-8000-00000000a11c', null, 'tab-a');
update public.piece_sections set ai_draft = 'Text' where id = '51000000-0000-4000-8000-000000000002';
select is(pg_temp.drafts('By hand'), 0, 'the web app does not leave this entry');

-- --- The basis ---

select isnt(public.piece_text_basis(pg_temp.piece('By app')), public.piece_text_basis(pg_temp.piece('By hand')), 'other text has another basis');
select set_config('test.basis', public.piece_text_basis(pg_temp.piece('By app')), true);
select public.complete_section('51000000-0000-4000-8000-000000000001');
select is(public.piece_text_basis(pg_temp.piece('By app')), current_setting('test.basis'), 'marking a section as written keeps the basis');
update public.piece_sections set content = 'Changed' where id = '51000000-0000-4000-8000-000000000001';
select isnt(public.piece_text_basis(pg_temp.piece('By app')), current_setting('test.basis'), 'new text changes it');

select pg_temp.sign_in('b0000000-0000-4000-8000-00000000b0b0', null, 'tab-b');
select throws_like(format('select public.piece_text_basis(%L)', (select id from public.piece_sections limit 0)), 'piece not found', 'no piece, no basis');
reset role;
select set_config('test.app_piece', pg_temp.piece('By app')::text, true);
set local role authenticated;
select throws_like($$ select public.piece_text_basis(current_setting('test.app_piece')::uuid) $$, 'piece not found', 'someone from outside the company gets no basis');
select throws_like($$ select public.sign_off(current_setting('test.app_piece')::uuid) $$, 'piece not found', 'and cannot sign off');

-- --- Sign-off through an app ---

select pg_temp.sign_in('a0000000-0000-4000-8000-00000000a11c', '0a000000-0000-4000-8000-000000000001', 'ai-1');
select throws_like($$ select public.sign_off(target_piece => pg_temp.piece('By app'), expected_basis => current_setting('test.basis')) $$,
  'the text changed after it was read', 'text that changed is not signed off');
select is((select stage::text from public.pieces where title = 'By app'), 'writing', 'the piece is still being written');
update public.pieces set final_text = 'Never shown' where title = 'By app';
select throws_like($$ select public.sign_off(target_piece => pg_temp.piece('By app'), expected_basis => public.piece_text_basis(pg_temp.piece('By app'))) $$,
  'a separate final version is saved%', 'a final version that was not shown is not signed off');
select is((select stage::text from public.pieces where title = 'By app'), 'writing', 'and the piece stays open');
update public.pieces set final_text = null where title = 'By app';
select lives_ok($$ select public.sign_off(target_piece => pg_temp.piece('By app'), expected_basis => public.piece_text_basis(pg_temp.piece('By app'))) $$,
  'the text that was read is signed off');
select is((select stage::text from public.pieces where title = 'By app'), 'done', 'the piece is done');
select is((select signed_off_by from public.pieces where title = 'By app'), 'a0000000-0000-4000-8000-00000000a11c'::uuid, 'signed by the person');
select is((select count(*)::integer from public.piece_events where piece_id = pg_temp.piece('By app') and action = 'signed_off' and detail ->> 'app' = 'ChatGPT'), 1,
  'and the history names the app');

-- --- The web app as before ---

select pg_temp.sign_in('a0000000-0000-4000-8000-00000000a11c', null, 'tab-a');
select throws_like($$ select public.sign_off(target_piece => pg_temp.piece('By hand'), final_version => null) $$,
  'every section must be written first', 'the rules are the same');
select public.complete_section('51000000-0000-4000-8000-000000000002');
select lives_ok($$ select public.sign_off(target_piece => pg_temp.piece('By hand'), final_version => null) $$, 'the call of the web app still works');
select is((select count(*)::integer from public.piece_events where piece_id = pg_temp.piece('By hand') and detail ? 'app'), 0, 'a person''s entries name no app');

-- --- Names that cannot be trusted ---

select pg_temp.sign_in('a0000000-0000-4000-8000-00000000a11c', '0a000000-0000-4000-8000-000000000002', 'ai-2');
select public.record_customer_approval(pg_temp.piece('By hand'), 'Priya');
select is((select detail ->> 'app' from public.piece_events where piece_id = pg_temp.piece('By hand') and action = 'customer_approval_recorded'), 'AI assistant',
  'an app that registered itself is not named');

-- --- Entries that Writ's own server writes ---

reset role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
insert into public.piece_events (company_id, piece_id, action, detail) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.piece('By hand'), 'exported', '{"kind":"wordpress","client_id":"0a000000-0000-4000-8000-000000000001"}'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', pg_temp.piece('By app'), 'exported', '{"kind":"wordpress"}');
select is((select detail from public.piece_events where piece_id = pg_temp.piece('By hand') and action = 'exported'), '{"kind":"wordpress","app":"ChatGPT"}'::jsonb,
  'the server passes the app on, and only its name is kept');
select is((select detail from public.piece_events where piece_id = pg_temp.piece('By app') and action = 'exported'), '{"kind":"wordpress"}'::jsonb,
  'an export from the web app names no app');
reset role;
select pg_temp.sign_in('a0000000-0000-4000-8000-00000000a11c', null, 'tab-a');
set local role authenticated;
select public.record_export(pg_temp.piece('By app'), 'markdown', '{"client_id":"0a000000-0000-4000-8000-000000000001","app":"ChatGPT"}');
select is((select detail ->> 'app' from public.piece_events where piece_id = pg_temp.piece('By app') and detail ->> 'kind' = 'markdown'), null,
  'a person cannot put an app''s name on their own entry');
select throws_ok($$ select public.app_name_of('0a000000-0000-4000-8000-000000000001') $$, '42501', null, 'and cannot read app names');
select throws_ok('select public.note_event_app()', '42501', null, 'the trigger function cannot be called');

reset role;
select * from finish();
rollback;
