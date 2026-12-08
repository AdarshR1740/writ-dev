-- Row level security: a company's data is private to its members, and only editors change settings.
-- Run with: npx -y supabase@2.122.1 test db   (it starts a database, applies every migration, and runs these files)
-- Each file runs in one transaction that is rolled back, so nothing is left behind.

begin;
select plan(17);

-- Three people and two companies. Rows are made as the database owner, which row level security does not apply to.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('b0000000-0000-4000-8000-0000000000b0', 'bob@example.com'),
  ('c0000000-0000-4000-8000-0000000ca201', 'carol@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', 'b0000000-0000-4000-8000-0000000000b0', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-0000000ca201', 'member'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-0000000000b0', 'editor');
insert into public.context_documents (company_id, kind) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'icp'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'icp');
with k as (
  insert into public.provider_keys (company_id, provider, key_hint, created_by)
  values ('aaaaaaaa-0000-4000-8000-00000000000a', 'openai', '…abcd', 'a0000000-0000-4000-8000-00000000a11c')
  returning id
)
insert into public.provider_key_secrets (key_id, ciphertext, iv, key_version) select id, 'ciphertext', 'iv', 1 from k;

-- 1. No table in `public` is left without row level security.
select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity $$,
  'every table in public has row level security on'
);

-- 2. Signing up makes a profile (the trigger on auth.users).
select is((select count(*) from public.profiles where email in ('alice@example.com', 'bob@example.com', 'carol@example.com'))::int, 3,
  'each new user gets a profile');

-- Alice: editor of A.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;

-- 3, 4.
select results_eq($$ select name from public.companies $$, $$ values ('Company A') $$, 'an editor sees her own company and no other');
select is((select count(*) from public.provider_keys)::int, 1, 'members see which providers have a key');
-- 5. The key itself is never readable from a browser: the table has no policy.
select is_empty($$ select * from public.provider_key_secrets $$, 'nobody reads key secrets through the API, not even an editor');

-- 6, 7. An editor may rename the company.
select lives_ok($$ update public.companies set name = 'Company A2' where id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$, 'an editor can update the company');
select is((select name from public.companies where id = 'aaaaaaaa-0000-4000-8000-00000000000a'), 'Company A2', 'and the change is saved');

-- Bob: editor of B only.
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-0000000000b0","role":"authenticated"}', true);

-- 8.
select results_eq($$ select name from public.companies $$, $$ values ('Company B') $$, 'another company sees only itself');
-- 9, 10, 11.
select is_empty($$ select * from public.context_documents where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$, 'another company cannot read this company''s documents');
select is_empty($$ select * from public.provider_keys where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$, 'or its provider keys');
select is_empty($$ select * from public.memberships where company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$, 'or its team list');

-- Carol: member of A.
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);

-- 12, 13. A member cannot change company settings: the update matches no row.
select lives_ok($$ update public.companies set name = 'Hacked' where id = 'aaaaaaaa-0000-4000-8000-00000000000a' $$, 'a member''s company update is not an error');
-- 14, 15. And cannot make herself an editor.
select lives_ok($$ update public.memberships set role = 'editor' where user_id = 'c0000000-0000-4000-8000-0000000ca201' $$, 'a member''s promotion of herself is not an error');

reset role;
select is((select name from public.companies where id = 'aaaaaaaa-0000-4000-8000-00000000000a'), 'Company A2', 'but the company name did not change');
select is((select role from public.memberships where user_id = 'c0000000-0000-4000-8000-0000000ca201'), 'member', 'and she is still a member');

-- 16. A company keeps at least one editor.
select throws_ok(
  $$ delete from public.memberships where company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' and user_id = 'b0000000-0000-4000-8000-0000000000b0' $$,
  'P0001', 'a company needs at least one editor', 'the last editor cannot be removed');

-- 17. Someone not signed in sees nothing.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is_empty($$ select id from public.companies $$, 'a request with no sign-in sees no company');

select * from finish();
rollback;
