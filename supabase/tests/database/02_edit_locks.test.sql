-- Edit locks: the database refuses a change to a part of a piece while another client holds that part's lock.
-- Run with: npx -y supabase@2.122.1 test db

begin;
select plan(21);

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
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Lock test', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
reset role;
insert into public.piece_sections (id, company_id, piece_id, position, heading) values
  ('51000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', (select id from public.pieces where title = 'Lock test'), 1, 'One'),
  ('51000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', (select id from public.pieces where title = 'Lock test'), 2, 'Two');

-- Alice, in her first tab, takes the outline lock.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
set local role authenticated;
select is((public.acquire_lock((select id from public.pieces where title = 'Lock test'), 'outline', null, 'tab-a', 'person') ->> 'ok')::boolean, true,
  'a free lock is taken');

-- Carol, in her tab, is kept out.
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
select is((public.acquire_lock((select id from public.pieces where title = 'Lock test'), 'outline', null, 'tab-b', 'person') ->> 'ok')::boolean, false,
  'a held lock is refused to someone else');
select is(public.acquire_lock((select id from public.pieces where title = 'Lock test'), 'outline', null, 'tab-b', 'person') ->> 'holder_label', 'alice',
  'and the refusal names who holds it');
select throws_like(
  $$ update public.pieces set title = 'Title 2' where title = 'Lock test' $$,
  'edit_locked: alice is editing this outline%', 'a change to the outline is refused while someone else holds the lock');
select lives_ok($$ update public.pieces set topic = 'A topic' where title = 'Lock test' $$,
  'a change to another part (the scope) is not blocked by the outline lock');

-- Alice, in the tab that holds it, may change the outline; her other tab may not.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select lives_ok($$ update public.pieces set title = 'Title 2' where title = 'Lock test' $$, 'the tab that holds the lock can change the outline');
select set_config('request.headers', '{"x-writ-client":"tab-c"}', true);
select throws_like($$ update public.pieces set title = 'Title 3' where title = 'Title 2' $$,
  'edit_locked: alice is editing this outline%', 'another tab of the same person is refused too');

-- Letting go frees it.
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select public.release_lock((select id from public.pieces where title = 'Title 2'), 'outline', null, 'tab-a');
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
select lives_ok($$ update public.pieces set title = 'Title 4' where title = 'Title 2' $$, 'after the holder lets go, someone else can change it');

-- A lock that ran out no longer blocks.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select is((public.acquire_lock((select id from public.pieces where title = 'Title 4'), 'outline', null, 'tab-a', 'person') ->> 'ok')::boolean, true,
  'the lock can be taken again');
reset role;
update public.edit_locks set expires_at = now() - interval '1 minute';
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
set local role authenticated;
select lives_ok($$ update public.pieces set title = 'Title 5' where title = 'Title 4' $$, 'a lock past its lease does not block');

-- Taking over.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select lives_ok($$ select public.acquire_lock((select id from public.pieces where title = 'Title 5'), 'outline', null, 'tab-a', 'person') $$,
  'alice takes the lock again');
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
select is((public.acquire_lock((select id from public.pieces where title = 'Title 5'), 'outline', null, 'tab-b', 'person', true) ->> 'ok')::boolean, true,
  'a take-over replaces a live holder');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select throws_like($$ update public.pieces set title = 'Title 6' where title = 'Title 5' $$,
  'edit_locked: carol is editing this outline%', 'the previous holder is now the one kept out');

-- The server (service role) writes for the person it acts for, and takes its own locks; the triggers do not check it.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select lives_ok($$ update public.pieces set title = 'Title 7' where title = 'Title 5' $$, 'the service role is not stopped by the trigger');
set local role authenticated;

-- A section's text has its own lock, per section.
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
select is((public.acquire_lock((select id from public.pieces where title = 'Title 7'), 'section', '51000000-0000-4000-8000-000000000001', 'tab-b', 'person') ->> 'ok')::boolean, true,
  'a section lock is taken');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select throws_like($$ update public.piece_sections set content = 'x' where id = '51000000-0000-4000-8000-000000000001' $$,
  'edit_locked: carol is editing this section%', 'the text of a locked section cannot be changed by someone else');
select lives_ok($$ update public.piece_sections set content = 'x' where id = '51000000-0000-4000-8000-000000000002' $$,
  'but another section is free');
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
select lives_ok($$ update public.piece_sections set content = 'y' where id = '51000000-0000-4000-8000-000000000001' $$,
  'and the holder can change the section she locked');

-- Who may take one, and what.
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-0000000000b0","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-z"}', true);
select throws_ok($$ select public.acquire_lock((select id from public.pieces where title = 'Title 7'), 'outline', null, 'tab-z', 'person') $$,
  'P0001', 'piece not found', 'a person outside the company cannot take a lock');
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select throws_ok($$ select public.acquire_lock((select id from public.pieces where title = 'Title 7'), 'nonsense', null, 'tab-b', 'person') $$,
  'P0001', 'a lock is on the scope, the research, the outline, a section or the final checks', 'an unknown kind of lock is refused');
select throws_ok($$ select public.call_lock_acquire(null::uuid, 'outline', null::uuid, 'x', null::uuid, 60) $$,
  '42501', null, 'the server''s own lock function cannot be called from a browser');

select * from finish();
rollback;
