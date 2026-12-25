-- "Ignore" on a flag changes the saved result of a check, and nothing else: the text keeps its version, so no check goes out of date.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(10);

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000a11c', 'alice@example.com'),
  ('c0000000-0000-4000-8000-0000000ca201', 'carol@example.com'),
  ('b0000000-0000-4000-8000-0000000000b0', 'bob@example.com');
insert into public.clients (id, name) values ('c1000000-0000-4000-8000-0000000000c1', 'Test client');
insert into public.companies (id, name, created_by, client_id) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'Company A', 'a0000000-0000-4000-8000-00000000a11c', 'c1000000-0000-4000-8000-0000000000c1'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'Company B', 'b0000000-0000-4000-8000-0000000000b0', 'c1000000-0000-4000-8000-0000000000c1');
insert into public.memberships (company_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'a0000000-0000-4000-8000-00000000a11c', 'editor'),
  ('aaaaaaaa-0000-4000-8000-00000000000a', 'c0000000-0000-4000-8000-0000000ca201', 'member'),
  ('bbbbbbbb-0000-4000-8000-00000000000b', 'b0000000-0000-4000-8000-0000000000b0', 'editor');

-- A piece with two sections, made the way the app makes one.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
set local role authenticated;
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Ignore test', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
reset role;
insert into public.piece_sections (id, company_id, piece_id, position, heading) values
  ('51000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', (select id from public.pieces where title = 'Ignore test'), 1, 'One'),
  ('51000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', (select id from public.pieces where title = 'Ignore test'), 2, 'Two');

update public.piece_sections set content = 'Costs fell. We won.' where id = '51000000-0000-4000-8000-000000000001';
update public.piece_sections set
  fact_check = jsonb_build_object('checked_at', 't1', 'rev', content_rev, 'flags', '[{"sentence":"Costs fell."},{"sentence":"We won."}]'::jsonb),
  prose_check = jsonb_build_object('checked_at', 't1', 'rev', content_rev, 'flags', '[{"original":"We won."}]'::jsonb)
  where id = '51000000-0000-4000-8000-000000000001';
create temp table before_v as select content_rev from public.piece_sections where id = '51000000-0000-4000-8000-000000000001';
grant select on before_v to authenticated;

-- The app's own update: the second flag ignored, only if the check has not run again.
create function pg_temp.ignore_second(ran_at text) returns integer language sql as $$
  with changed as (
    update public.piece_sections set fact_check = jsonb_set(fact_check, '{flags,1,ignored}', 'true')
      where id = '51000000-0000-4000-8000-000000000001' and fact_check ->> 'checked_at' = ran_at returning 1)
  select count(*)::integer from changed;
$$;

select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
set local role authenticated;
select is((public.acquire_lock((select id from public.pieces where title = 'Ignore test'), 'section', '51000000-0000-4000-8000-000000000001', 'tab-b', 'person') ->> 'ok')::boolean, true,
  'carol takes the section');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select throws_like($$ select pg_temp.ignore_second('t1') $$, 'edit_locked: carol is editing this section%', 'someone else cannot ignore a flag of a locked section');

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-0000000000b0","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-c"}', true);
select is(pg_temp.ignore_second('t1'), 0, 'another company cannot reach the flag');

select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
select is(pg_temp.ignore_second('t0'), 0, 'nothing changes when the check has run again');
select is(pg_temp.ignore_second('t1'), 1, 'the holder can ignore a flag');

select is(fact_check #> '{flags,1,ignored}', 'true'::jsonb, 'the flag is ignored') from public.piece_sections where id = '51000000-0000-4000-8000-000000000001';
select is(fact_check #> '{flags,0}', '{"sentence":"Costs fell."}'::jsonb, 'the other flag is as it was') from public.piece_sections where id = '51000000-0000-4000-8000-000000000001';
select is(content_rev, (select content_rev from before_v), 'the version of the text stays the same') from public.piece_sections where id = '51000000-0000-4000-8000-000000000001';
select is((fact_check ->> 'rev')::integer, content_rev, 'so the check is not out of date') from public.piece_sections where id = '51000000-0000-4000-8000-000000000001';
select is((prose_check ->> 'rev')::integer, content_rev, 'and neither is another check') from public.piece_sections where id = '51000000-0000-4000-8000-000000000001';

select * from finish();
rollback;
