-- The "Reads well" check result is part of a section: it needs the section's lock and raises the section's version.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(5);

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
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Prose test', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
reset role;
insert into public.piece_sections (id, company_id, piece_id, position, heading) values
  ('51000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', (select id from public.pieces where title = 'Prose test'), 1, 'One'),
  ('51000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', (select id from public.pieces where title = 'Prose test'), 2, 'Two');

select is(public.default_recipe() -> 'checks' ->> 'prose', 'true', 'the check is on in the default workflow');

select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
set local role authenticated;
select is((public.acquire_lock((select id from public.pieces where title = 'Prose test'), 'section', '51000000-0000-4000-8000-000000000001', 'tab-b', 'person') ->> 'ok')::boolean, true,
  'carol takes the section');
reset role;
create temp table before_v as select max(version) as v from public.step_versions where section_id = '51000000-0000-4000-8000-000000000001';
set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select throws_like($$ update public.piece_sections set prose_check = '{"flags":[]}'::jsonb where id = '51000000-0000-4000-8000-000000000001' $$,
  'edit_locked: carol is editing this section%', 'someone else cannot save the check on a locked section');

select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
select lives_ok($$ update public.piece_sections set prose_check = '{"flags":[]}'::jsonb where id = '51000000-0000-4000-8000-000000000001' $$,
  'the holder can save it');
reset role;
select ok((select max(version) from public.step_versions where section_id = '51000000-0000-4000-8000-000000000001')
  > coalesce((select v from before_v), '-infinity'::timestamptz), 'saving it raises the section version');

select * from finish();
rollback;
