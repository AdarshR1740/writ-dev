-- Client accounts, part 3: platform admin reads, each one logged.
-- Spec: docs/specs/client-accounts.md criteria 20-26.
-- Run with: npx -y supabase@2.122.1 test db
begin;
select plan(53);

insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000001', 'olive@example.com', now()),
  ('00000000-0000-4000-8000-000000000002', 'admin@example.com', now()),
  ('00000000-0000-4000-8000-000000000003', 'pat@example.com', now()),
  ('00000000-0000-4000-8000-000000000006', 'zed@example.com', now()),
  ('00000000-0000-4000-8000-000000000007', 'eddie@example.com', now()),
  ('00000000-0000-4000-8000-000000000008', 'mia@example.com', now());

-- Client X: Olive owns it; Eddie (editor of A) and Mia (member of A) belong to it.
-- Client Y: Zed owns it. The admin and Pat have no client. Pat is not an admin.
insert into public.clients (id, name) values
  ('c1000000-0000-4000-8000-0000000000c1', 'Client X'),
  ('c2000000-0000-4000-8000-0000000000c2', 'Client Y');
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'owner'
  where id = '00000000-0000-4000-8000-000000000001';
update public.profiles set client_id = 'c1000000-0000-4000-8000-0000000000c1', client_role = 'member'
  where id in ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000008');
update public.profiles set client_id = 'c2000000-0000-4000-8000-0000000000c2', client_role = 'owner'
  where id = '00000000-0000-4000-8000-000000000006';
insert into public.platform_admins (user_id) values ('00000000-0000-4000-8000-000000000002');

-- The client owner gets an owner row in each company by a trigger.
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', '00000000-0000-4000-8000-000000000007', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', '00000000-0000-4000-8000-000000000006', 'c2000000-0000-4000-8000-0000000000c2');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000007', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000008', 'member');

-- Company A data: 51 pieces (one with two sections, 50 older ones), a document, usage, a private chat.
insert into public.pieces (id, company_id, title, created_by, stage, updated_at) values
  ('d1000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', 'Main piece', '00000000-0000-4000-8000-000000000007', 'writing', now());
insert into public.pieces (company_id, title, created_by, updated_at)
  select 'aaaaaaaa-0000-4000-8000-00000000000a', 'Older ' || g, '00000000-0000-4000-8000-000000000007', now() - interval '1 day'
  from generate_series(1, 50) g;
insert into public.piece_sections (company_id, piece_id, position, heading, content) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'd1000000-0000-4000-8000-000000000001', 1, 'One', 'Section one text'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'd1000000-0000-4000-8000-000000000001', 2, 'Two', 'Section two text');
insert into public.context_documents (company_id, kind, content) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'icp', 'Our ICP');
insert into public.usage_events (company_id, user_id, task, task_type, provider, model, cost_usd) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000007', 't', 'write', 'anthropic', 'm', 0.5),
  ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000007', 't', 'write', 'anthropic', 'm', 0.25);
insert into public.ask_messages (company_id, user_id, role, content) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000007', 'user', 'a private question');

-- A snapshot of the company data, to show no admin call changes it (criterion 22).
create temp table snap as select
  (select count(*) from public.companies) c, (select count(*) from public.pieces) p,
  (select count(*) from public.memberships) m, (select count(*) from public.piece_sections) s,
  (select count(*) from public.context_documents) d, (select count(*) from public.usage_events) u;
grant select on snap to authenticated;

-- ---------------------------------------------------------------------------
-- Pat is not an admin.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
-- 21. Every admin function fails for a non-admin.
select throws_ok($$ select * from public.admin_list_clients() $$, 'P0001', 'Not allowed.', 'a non-admin cannot list clients');
select throws_ok($$ select public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1) $$, 'P0001', 'Not allowed.', 'a non-admin cannot read a company');
select throws_ok($$ select * from public.admin_list_access_log(1) $$, 'P0001', 'Not allowed.', 'a non-admin cannot list the log');
-- 26. A person who is not a client owner cannot read a client log.
select throws_ok($$ select * from public.client_access_log() $$, 'P0001', 'Only a client owner can read the access log.', 'a person with no client cannot read a log');
select throws_ok($$ select * from public.admin_access_log $$, '42501', null, 'a non-admin cannot read the log table');
-- 20. A signed-in user cannot write the admin list.
select throws_ok($$ insert into public.platform_admins (user_id) values ('00000000-0000-4000-8000-000000000003') $$, '42501', null, 'a person cannot make themselves an admin');
reset role;
select is((select count(*) from public.admin_access_log), 0::bigint, 'failed calls write no log row');

-- ---------------------------------------------------------------------------
-- The admin.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
-- 20. Not even an admin writes the admin list through the app.
select throws_ok($$ insert into public.platform_admins (user_id) values ('00000000-0000-4000-8000-000000000003') $$, '42501', null, 'an admin cannot add an admin through the API');
select results_eq(
  $$ with d as (delete from public.platform_admins returning 1) select count(*)::int from d $$,
  array[0], 'an admin cannot remove an admin through the API');
-- 25. Not even an admin edits or deletes a log row, or reads the table.
select throws_ok($$ update public.admin_access_log set action = 'list_log' $$, '42501', null, 'an admin cannot edit a log row');
select throws_ok($$ delete from public.admin_access_log $$, '42501', null, 'an admin cannot delete a log row');
select throws_ok($$ select * from public.admin_access_log $$, '42501', null, 'an admin cannot read the log table directly');

-- 24. List clients: logged call 1 and 2 of list_clients.
select is(
  (select owner_email || '/' || company_count || '/' || person_count from public.admin_list_clients() where client_name = 'Client X'),
  'olive@example.com/1/3', 'the client list shows owner email, company count and person count');
select is(
  array(select jsonb_object_keys(to_jsonb(t)) from (select * from public.admin_list_clients() limit 1) t order by 1),
  array['client_id', 'client_name', 'companies', 'company_count', 'owner_email', 'person_count'],
  'the client list has exactly these fields');

-- 24. Read company A: logged calls 1 to 8 of read_company on A.
select is(
  array(select jsonb_object_keys(public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1)) order by 1),
  array['company', 'context_documents', 'page', 'page_size', 'pieces', 'pieces_total', 'team', 'usage'],
  'the company read has exactly these parts (no key secrets, no chats)');
select is(
  (select (j->>'pieces_total') || '/' || jsonb_array_length(j->'pieces')
     from (select public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1) j) x),
  '51/50', 'page 1 has 50 of 51 pieces');
select is(
  (select jsonb_array_length(j->'pieces') from (select public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 2) j) x),
  1, 'page 2 has the last piece');
select is(
  (select string_agg((e->>'email') || ':' || (e->>'role'), ',' order by e->>'email')
     from (select public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1) j) x, jsonb_array_elements(x.j->'team') e),
  'eddie@example.com:editor,mia@example.com:member,olive@example.com:owner', 'the team shows email and company role');
select is(
  (select e->'sections'->0->>'text' || '|' || (e->>'status')
     from (select public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1) j) x, jsonb_array_elements(x.j->'pieces') e
     where e->>'title' = 'Main piece'),
  'Section one text|writing', 'a piece shows its status and section text');
select is(
  (select j->'context_documents'->0->>'content' from (select public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1) j) x),
  'Our ICP', 'the company read shows context documents');
select is(
  (select (j->'usage'->0->>'calls') || '/' || round((j->'usage'->0->>'cost_usd')::numeric, 2)::text
     from (select public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1) j) x),
  '2/0.75', 'the company read shows usage totals per month');
select is(
  position('a private question' in public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1)::text),
  0, 'the company read never shows Ask Writ chats');
select lives_ok($$ select public.admin_read_company('bbbbbbbb-0000-4000-8000-00000000000b', 1) $$, 'the admin reads company B (logged once)');
select throws_ok($$ select public.admin_read_company('99999999-0000-4000-8000-000000000099', 1) $$, 'P0001', 'Company not found.', 'an unknown company fails');

-- 22. An admin in no client sees no company in the normal app, and cannot change one.
select is((select count(*) from public.companies), 0::bigint, 'an admin sees no company through the normal app');
select is((select count(*) from public.pieces), 0::bigint, 'an admin sees no piece through the normal app');
select results_eq(
  $$ with u as (update public.companies set name = 'Hacked' returning 1) select count(*)::int from u $$,
  array[0], 'an admin changes no company through the normal app');

-- 26. The admin sees who read what (this read is the first list_log row).
select is(
  (select count(*) from public.admin_list_access_log(1) where admin_id = '00000000-0000-4000-8000-000000000002' and action = 'read_company'),
  9::bigint, 'the admin log shows the admin id for each read');

-- 23. Each call wrote exactly one row, in the same call.
reset role;
select is((select count(*) from public.admin_access_log where action = 'list_clients' and client_id is null and company_id is null), 2::bigint, 'each list_clients call wrote one row');
select is((select count(*) from public.admin_access_log where action = 'read_company' and company_id = 'aaaaaaaa-0000-4000-8000-00000000000a' and client_id = 'c1000000-0000-4000-8000-0000000000c1'), 8::bigint, 'each read of company A wrote one row with its client');
select is((select count(*) from public.admin_access_log where action = 'read_company' and company_id = 'bbbbbbbb-0000-4000-8000-00000000000b' and client_id = 'c2000000-0000-4000-8000-0000000000c2'), 1::bigint, 'the read of company B wrote one row with its client');
select is((select count(*) from public.admin_access_log where action = 'list_log' and client_id is null and company_id is null), 1::bigint, 'the log list wrote one row');
select is((select count(*) from public.admin_access_log where admin_id <> '00000000-0000-4000-8000-000000000002'), 0::bigint, 'every row names the admin');
select is((select count(*) from public.admin_access_log), 12::bigint, 'no failed or non-admin call wrote a row');

-- 23. If the log row cannot be written, the call fails and returns no data.
alter table public.admin_access_log add constraint force_fail check (false) not valid;
set local role authenticated;
select throws_ok($$ select * from public.admin_list_clients() $$, '23514', null, 'list_clients fails when the log cannot be written');
select throws_ok($$ select public.admin_read_company('aaaaaaaa-0000-4000-8000-00000000000a', 1) $$, '23514', null, 'read_company fails when the log cannot be written');
select throws_ok($$ select * from public.admin_list_access_log(1) $$, '23514', null, 'list_log fails when the log cannot be written');
reset role;
alter table public.admin_access_log drop constraint force_fail;
select is((select count(*) from public.admin_access_log), 12::bigint, 'the failed calls left no log row');

-- 25. Nobody edits or deletes a log row, even a role that can reach the table.
select throws_ok($$ update public.admin_access_log set action = 'list_log' $$, 'P0001', 'The admin access log cannot be changed.', 'a log row cannot be updated');
select throws_ok($$ delete from public.admin_access_log $$, 'P0001', 'The admin access log cannot be changed.', 'a log row cannot be deleted');
select throws_ok($$ truncate public.admin_access_log $$, 'P0001', 'The admin access log cannot be changed.', 'the log cannot be truncated');
select is((select count(*) from public.admin_access_log), 12::bigint, 'the log is intact');

-- ---------------------------------------------------------------------------
-- Client owners.
-- ---------------------------------------------------------------------------
-- 26. Olive (owner of client X) reads the 8 rows for her client, no admin identity.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.client_access_log()), 8::bigint, 'a client owner reads the rows of their own client');
select is(
  array(select jsonb_object_keys(to_jsonb(t)) from (select * from public.client_access_log() limit 1) t order by 1),
  array['action', 'company_id', 'company_name', 'created_at', 'visitor'], 'the client log has no admin id');
select is((select string_agg(distinct visitor, ',') from public.client_access_log()), 'Writ staff', 'the visitor is shown as Writ staff');
select is((select string_agg(distinct company_name, ',') from public.client_access_log()), 'Company A', 'the client log shows the company');
select is((select string_agg(distinct action, ',') from public.client_access_log()), 'read_company', 'the client log shows what was read');
select throws_ok($$ select * from public.admin_access_log $$, '42501', null, 'a client owner cannot read the log table');
select throws_ok($$ delete from public.admin_access_log $$, '42501', null, 'a client owner cannot delete a log row');
select throws_ok($$ select * from public.admin_list_clients() $$, 'P0001', 'Not allowed.', 'a client owner cannot use admin functions');

-- Zed (owner of client Y) sees only the one row for his client.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
select is((select count(*) || '/' || min(company_name) from public.client_access_log()), '1/Company B', 'another client owner sees only their own rows');

-- Eddie (editor, not owner) reads nothing.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
select throws_ok($$ select * from public.client_access_log() $$, 'P0001', 'Only a client owner can read the access log.', 'a client member who is not the owner cannot read the log');
reset role;

-- 22. No admin call changed company data.
select is(
  (select row(c, p, m, s, d, u)::text from snap),
  (select row((select count(*) from public.companies), (select count(*) from public.pieces), (select count(*) from public.memberships),
     (select count(*) from public.piece_sections), (select count(*) from public.context_documents), (select count(*) from public.usage_events))::text),
  'no admin call changed company data');

select * from finish();
rollback;
