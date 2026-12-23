-- Edit locks and step versions name the AI app the token was issued to.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(13);

insert into auth.users (id, email) values ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'editor');
insert into auth.oauth_clients (id, registration_type, redirect_uris, grant_types, client_name, client_type, token_endpoint_auth_method, deleted_at) values
  ('0a000000-0000-4000-8000-000000000001', 'manual', 'https://example.com/cb', 'authorization_code', 'Antigravity', 'confidential', 'client_secret_post', null),
  ('0a000000-0000-4000-8000-000000000002', 'dynamic', 'https://example.com/cb', 'authorization_code', 'Claude', 'confidential', 'client_secret_post', null),
  ('0a000000-0000-4000-8000-000000000003', 'manual', 'https://example.com/cb', 'authorization_code', 'Old app', 'confidential', 'client_secret_post', now());

create function pg_temp.sign_in(app text, client text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object('sub', 'a0000000-0000-4000-8000-00000000a11c', 'role', 'authenticated', 'client_id', app))::text, true),
         set_config('request.headers', jsonb_build_object('x-writ-client', client)::text, true);
$$;
-- Takes the scope lock as this connection, and returns the name on it.
create function pg_temp.lock_label(client text, kind text) returns text language plpgsql as $$
begin
  perform public.acquire_lock((select id from public.pieces where title = 'App names'), 'scope', null, client, kind, true);
  return (select holder_label from public.edit_locks where scope = 'scope' and piece_id = (select id from public.pieces where title = 'App names'));
end;
$$;

select pg_temp.sign_in(null, 'tab-a');
set local role authenticated;
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'App names', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);

select pg_temp.sign_in('0a000000-0000-4000-8000-000000000001', 'ai-1');
select is(pg_temp.lock_label('ai-1', 'ai'), 'Antigravity (for alice)', 'the lock names the app');
update public.pieces set topic = 'one' where title = 'App names';
select is((select changed_by_label from public.step_versions where scope = 'scope'), 'Antigravity (for alice)', 'the change names the app');
select is((select changed_by_client from public.step_versions where scope = 'scope'), 'ai-1', 'the change keeps the connection id');

select pg_temp.sign_in('0a000000-0000-4000-8000-000000000002', 'ai-2');
select is(pg_temp.lock_label('ai-2', 'ai'), 'AI assistant (for alice)', 'an app that registered itself is not believed');
select pg_temp.sign_in('0a000000-0000-4000-8000-000000000003', 'ai-3');
select is(pg_temp.lock_label('ai-3', 'ai'), 'AI assistant (for alice)', 'a deleted app has no name');
select pg_temp.sign_in('0a000000-0000-4000-8000-000000000009', 'ai-6');
select is(pg_temp.lock_label('ai-6', 'ai'), 'AI assistant (for alice)', 'an app Writ does not know has no name');
update public.pieces set topic = 'unknown app' where title = 'App names';
select is((select changed_by_label from public.step_versions where scope = 'scope'), 'AI assistant (for alice)', 'and its save still goes through');
select pg_temp.sign_in('not-a-uuid', 'ai-4');
select is(pg_temp.lock_label('ai-4', 'ai'), 'AI assistant (for alice)', 'an unreadable app id does not stop the lock');
select pg_temp.sign_in(null, 'ai-5');
select is(pg_temp.lock_label('ai-5', 'ai'), 'AI assistant (for alice)', 'a token with no app still works');

select pg_temp.sign_in(null, 'tab-a');
select is(pg_temp.lock_label('tab-a', 'person'), 'alice', 'a person keeps their own name');
update public.pieces set topic = 'two' where title = 'App names';
select is((select changed_by_label from public.step_versions where scope = 'scope'), 'alice', 'so does their change');
select is((select changed_by_client from public.step_versions where scope = 'scope'), null, 'and no connection id is kept for a person');

select throws_ok('select public.ai_app_name()', '42501', null, 'a signed-in user cannot read app names');
reset role;

select * from finish();
rollback;
