-- The outline's alignment check: who may read the two fingerprints, what changes them, and the lock on the saved result.
-- Spec: docs/specs/outline-redesign.md. Run with: npx -y supabase@2.122.1 test db

begin;
select plan(32);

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
select public.create_piece('aaaaaaaa-0000-4000-8000-00000000000a', 'Alignment test', ''::text, ''::text, null::uuid, ''::text, ''::text, ''::text);
reset role;
create temp table t as select id as pid from public.pieces where title = 'Alignment test';
grant select on t to authenticated, service_role, anon;
update public.piece_contracts set core_question = 'Why?', expectations = '[{"id":"e1","text":"One"},{"id":"e2","text":"Two"}]'::jsonb
  where piece_id = (select pid from t);
insert into public.piece_sections (id, company_id, piece_id, position, heading, purpose, expectation_ids) values
  ('51000000-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-00000000000a', (select pid from t), 1, 'One', 'Says why', '{e1,e2}'),
  ('51000000-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-00000000000a', (select pid from t), 2, 'Two', '', '{}');

-- --- Who may ask ---
set local role authenticated;
select ok((public.outline_basis((select pid from t)) ->> 'outline') <> '' and (public.outline_basis((select pid from t)) ->> 'scope') <> '',
  'a member of the company gets both fingerprints');
select throws_ok($$ select public.outline_basis('00000000-0000-4000-8000-00000000dead') $$, 'P0001', 'piece not found', 'an unknown piece is refused');
reset role;
create temp table member_basis as select public.outline_basis((select pid from t)) as b;
grant select on member_basis to service_role;

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-0000000000b0","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.outline_basis((select pid from t)) $$, 'P0001', 'piece not found', 'a member of another company gets the same refusal');
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.outline_basis((select pid from t)) $$, '42501', null, 'someone who is not signed in cannot call it');
reset role;

select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.outline_basis((select pid from t)) $$, 'P0001', 'piece not found', 'a call with no role at all is refused');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select is(public.outline_basis((select pid from t)), (select b from member_basis), 'the server gets the same fingerprints as a member');
reset role;

-- --- What changes them ---
-- moved(change) makes one change, reports which fingerprints it changed ('outline', 'scope', 'outline,scope' or ''), and undoes it.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
create function pg_temp.moved(change text) returns text language plpgsql as $$
declare
  pid uuid := (select t.pid from t);
  before jsonb := public.outline_basis(pid);
  after jsonb;
  n integer;
begin
  begin
    execute change;
    get diagnostics n = row_count;
    if n = 0 then return 'the change matched no row'; end if;
    after := public.outline_basis(pid);
    if after ->> 'outline' is null or after ->> 'scope' is null then return 'a fingerprint is missing'; end if;
    raise exception 'undo' using errcode = 'UNDO1';
  exception when sqlstate 'UNDO1' then null;
  end;
  return concat_ws(',', case when before -> 'outline' <> after -> 'outline' then 'outline' end,
                        case when before -> 'scope' <> after -> 'scope' then 'scope' end);
end;
$$;

select is(pg_temp.moved($$ update public.piece_sections set heading = 'Other' where heading = 'One' $$), 'outline', 'a heading changes the outline');
select is(pg_temp.moved($$ update public.piece_sections set purpose = 'Other' where heading = 'One' $$), 'outline', 'so does a direction');
select is(pg_temp.moved($$ update public.piece_sections set level = 3 where heading = 'Two' $$), 'outline', 'a level');
select is(pg_temp.moved($$ update public.piece_sections set expectation_ids = '{e1}' where heading = 'One' $$), 'outline', 'a linked point');
select is(pg_temp.moved($$ update public.piece_sections set position = 3 - position where piece_id = (select pid from t) $$), 'outline', 'the order');
select is(pg_temp.moved($$ delete from public.piece_sections where heading = 'Two' $$), 'outline', 'and a removed section');
select is(pg_temp.moved($$ delete from public.piece_sections where piece_id = (select pid from t) $$), 'outline', 'an outline with no sections still has a fingerprint');

select is(pg_temp.moved($$ update public.pieces set title = 'Other' where id = (select pid from t) $$), 'scope', 'the title changes the scope');
select is(pg_temp.moved($$ update public.pieces set topic = 'Other' where id = (select pid from t) $$), 'scope', 'so does the topic');
select is(pg_temp.moved($$ update public.pieces set primary_keyword = 'Other' where id = (select pid from t) $$), 'scope', 'the keyword');
select is(pg_temp.moved($$ update public.pieces set goal = 'Other' where id = (select pid from t) $$), 'scope', 'the goal');
select is(pg_temp.moved($$ update public.pieces set audience_notes = 'Other' where id = (select pid from t) $$), 'scope', 'the audience');
select is(pg_temp.moved($$ update public.piece_contracts set core_question = 'How?' where piece_id = (select pid from t) $$), 'scope', 'the core question');
select is(pg_temp.moved($$ update public.piece_contracts set expectations = '[{"id":"e1","text":"One"}]'::jsonb where piece_id = (select pid from t) $$),
  'scope', 'and the points');

select is(pg_temp.moved($$ update public.piece_sections set position = position + 10 where piece_id = (select pid from t) $$), '', 'the same order with other numbers changes nothing');
select is(pg_temp.moved($$ update public.piece_sections set expectation_ids = '{e2,e1}' where heading = 'One' $$), '', 'nor does the order in which points were linked');
select is(pg_temp.moved($$ update public.piece_sections set content = 'Text', structure = '[{"type":"answer","note":"x"}]', depth = 'deep' where heading = 'One' $$),
  '', 'nor a section''s text, content plan or depth');
select is(pg_temp.moved($$ update public.piece_contracts set confirmed_at = now() where piece_id = (select pid from t) $$), '', 'nor confirming the scope');
select is(pg_temp.moved($$ update public.pieces set outline_alignment = '{"verdict":"matches"}' where id = (select pid from t) $$), '', 'nor saving the result');

-- --- The lock on the result ---
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
set local role authenticated;
select is((public.acquire_lock((select pid from t), 'outline', null, 'tab-b', 'person') ->> 'ok')::boolean, true, 'carol takes the outline');
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000a11c","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-a"}', true);
select throws_like($$ update public.pieces set outline_alignment = '{"verdict":"matches"}' where id = (select pid from t) $$,
  'edit_locked: carol is editing this outline%', 'someone else cannot save a result over a locked outline');
reset role;
create temp table versions_before as select scope, section_id, version from public.step_versions where piece_id = (select pid from t);
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000ca201","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-b"}', true);
set local role authenticated;
select lives_ok($$ update public.pieces set outline_alignment = '{"verdict":"matches"}' where id = (select pid from t) $$, 'the holder can save it');
select is((select outline_alignment ->> 'verdict' from public.pieces where id = (select pid from t)), 'matches', 'and it is stored');
reset role;
select ok((select count(*) from versions_before where scope = 'outline') = 1, 'the outline has a version');
select results_eq($$ select scope, section_id, version from public.step_versions where piece_id = (select pid from t) order by 1, 2 $$,
  $$ select scope, section_id, version from versions_before order by 1, 2 $$, 'and saving a check does not raise it: a check is not an edit');

select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-0000000000b0","role":"authenticated"}', true);
select set_config('request.headers', '{"x-writ-client":"tab-d"}', true);
set local role authenticated;
select is((select count(*) from public.pieces where id = (select pid from t))::int, 0, 'another company cannot read the result');
reset role;

select * from finish();
rollback;
