-- Finished pieces: a new version, a small correction, a review, and pieces made from a plan.
-- Spec: docs/specs/mcp-finished-pieces.md. Numbers in brackets are its acceptance criteria.
-- No table changes. Each function that exists already is its latest version plus what is described above it.

-- ---------------------------------------------------------------------------
-- 1. New versions
-- ---------------------------------------------------------------------------

-- From 20261222000000_post_beats.sql. A new version keeps the record of a section that started from an AI draft, and the scope points
-- that a section answers (28).
create or replace function public.enter_stage(target_piece uuid, target text) returns text
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  r jsonb;
  next_stage text := target;
  exp_ids text[];
  h jsonb;
  i integer := 0;
  beats jsonb;
begin
  select * into p from pieces where id = target_piece for update;
  r := p.recipe;
  if next_stage = 'contract' and r #>> '{contract,mode}' = 'off' then next_stage := 'research'; end if;
  if next_stage = 'research' and not recipe_on(r, '{research,enabled}') then next_stage := 'outline'; end if;
  if next_stage = 'outline' then
    if r #>> '{outline,mode}' = 'off' then
      exp_ids := scope_point_ids(p.id);
      if not exists (select 1 from piece_sections where piece_id = p.id) then
        -- A revision of a single-section piece keeps its text to edit.
        insert into piece_sections (company_id, piece_id, position, heading, expectation_ids, content, ai_draft, status)
          values (p.company_id, p.id, 1, p.title, coalesce(exp_ids, '{}'),
                  coalesce((select string_agg(seed_el ->> 'content', E'\n\n') from jsonb_array_elements(coalesce(p.outline_seed, '[]'::jsonb)) seed_el), ''),
                  (select string_agg(seed_el ->> 'ai_draft', E'\n\n') from jsonb_array_elements(coalesce(p.outline_seed, '[]'::jsonb)) seed_el),
                  first_section_status(r));
      elsif (select count(*) from piece_sections where piece_id = p.id) = 1 then
        -- The scope may have been reopened and changed since the section was made: it owes the points as they are now.
        update piece_sections set expectation_ids = exp_ids where piece_id = p.id and expectation_ids is distinct from exp_ids;
      end if;
      update pieces set outline_confirmed_at = coalesce(outline_confirmed_at, now()) where id = p.id;
      next_stage := 'writing';
    elsif r #>> '{outline,mode}' = 'beats' then
      -- A post: one section under the piece's title, planned as beats. The piece waits here until they are confirmed.
      if not exists (select 1 from piece_sections where piece_id = p.id) then
        -- A revision keeps its beats. Anything else starts with the format's names and empty lines.
        select jsonb_agg(b) into beats
          from jsonb_array_elements(coalesce(p.outline_seed, '[]'::jsonb)) seed_el,
               jsonb_array_elements(case when jsonb_typeof(seed_el -> 'structure') = 'array' then seed_el -> 'structure' else '[]'::jsonb end) b
          where b ->> 'type' = 'beat';
        if beats is null then
          select jsonb_agg(jsonb_build_object('type', 'beat', 'name', t, 'note', '')) into beats
            from jsonb_array_elements_text(coalesce(r #> '{outline,template}', '[]'::jsonb)) t;
        end if;
        insert into piece_sections (company_id, piece_id, position, heading, expectation_ids, structure, content, ai_draft, status)
          values (p.company_id, p.id, 1, p.title, scope_point_ids(p.id), beats,
                  coalesce((select string_agg(seed_el ->> 'content', E'\n\n') from jsonb_array_elements(coalesce(p.outline_seed, '[]'::jsonb)) seed_el), ''),
                  (select string_agg(seed_el ->> 'ai_draft', E'\n\n') from jsonb_array_elements(coalesce(p.outline_seed, '[]'::jsonb)) seed_el),
                  first_section_status(r));
      end if;
    elsif not exists (select 1 from piece_sections where piece_id = p.id) then
      if p.outline_seed is not null and jsonb_array_length(p.outline_seed) > 0 then
        for h in select * from jsonb_array_elements(p.outline_seed) loop
          i := i + 1;
          -- Sub-headings come back only into a free outline; any other outline gets main headings alone.
          insert into piece_sections (company_id, piece_id, position, heading, purpose, content, ai_draft, expectation_ids, status, level, depth)
            values (p.company_id, p.id, i, coalesce(h ->> 'heading', 'Section ' || i), coalesce(h ->> 'purpose', ''),
                    coalesce(h ->> 'content', ''), h ->> 'ai_draft',
                    -- Only the scope points that still exist.
                    coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(h -> 'expectation_ids', '[]'::jsonb)) x
                              where x = any (scope_point_ids(p.id))), '{}'),
                    first_section_status(r),
                    case when (h ->> 'level') = '3' and i > 1 and r #>> '{outline,mode}' = 'free' then 3 else 2 end,
                    case when (h ->> 'depth') in ('short', 'standard', 'deep') then h ->> 'depth' else 'standard' end);
        end loop;
      elsif r #>> '{outline,mode}' = 'fixed' then
        for h in select to_jsonb(t) from jsonb_array_elements_text(r -> 'outline' -> 'template') t loop
          i := i + 1;
          insert into piece_sections (company_id, piece_id, position, heading, status)
            values (p.company_id, p.id, i, h #>> '{}', first_section_status(r));
        end loop;
      end if;
    end if;
  end if;
  update pieces set stage = next_stage, updated_at = now() where id = p.id;
  return next_stage;
end;
$$;

-- From 20261230000000_planning.sql. The same fact is carried once: a section's item is a copy of the piece's own (29). When only one copy
-- is marked as not found, that mark is the one that stays (49).
create or replace function public.carry_items(target_piece uuid, item_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  n integer;
begin
  select * into p from pieces where id = target_piece;
  insert into research_items (company_id, piece_id, scope, source_id, card_id, statement, quote, source_type, secondary,
                              quote_status, quote_check, quote_checked_at, status, edited, reviewed_by, reviewed_at, carried_from)
    select p.company_id, p.id, 'piece', r.source_id, r.card_id, r.statement, r.quote, r.source_type, r.secondary,
           r.quote_status, r.quote_check, r.quote_checked_at, 'approved', r.edited, r.reviewed_by, r.reviewed_at, r.id
      from (select distinct on (i.source_id, i.card_id, i.statement, i.quote) i.*
              from research_items i
             where i.id = any (item_ids) and i.company_id = p.company_id and i.status = 'approved'
             order by i.source_id, i.card_id, i.statement, i.quote, (i.quote_check is not distinct from 'not_found') desc, (i.scope = 'piece') desc, i.created_at, i.id) r
     where not exists (select 1 from research_items x where x.piece_id = p.id and x.scope = 'piece'
                         and x.source_id is not distinct from r.source_id and x.card_id is not distinct from r.card_id
                         and x.statement = r.statement and x.quote = r.quote);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- What a full revision and a correction share: the checks, the new row, its scope, and the links and history. Sections and research
-- are the caller's. One version is open at a time (31): the lock is for all versions of the piece, so two calls cannot both pass.
create function public.new_version_of(source_piece uuid, new_recipe jsonb, detail jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s pieces;
  open_version integer;
  newest pieces;
  new_id uuid;
begin
  select * into s from pieces where id = source_piece;
  if s.id is null or not is_member(s.company_id) then raise exception 'piece not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('piece-version:' || s.company_id || ':' || s.code, 0));
  -- Read again: the piece may have changed while this waited.
  select * into s from pieces where id = source_piece for update;
  if s.id is null then raise exception 'piece not found'; end if;
  if s.stage <> 'done' then raise exception 'only finished pieces can be revised'; end if;
  select version into open_version from pieces where company_id = s.company_id and code = s.code and stage <> 'done' order by version desc limit 1;
  if open_version is not null then raise exception 'v% is in progress already', open_version; end if;
  select * into newest from pieces where company_id = s.company_id and code = s.code order by version desc limit 1;

  insert into pieces (company_id, title, topic, primary_keyword, format_id, goal, audience_notes, section_timing, recipe,
                      brief_extra, code, version, lineage_id, origin_notes, created_by)
    values (s.company_id, s.title, s.topic, s.primary_keyword, s.format_id, s.goal, s.audience_notes, s.section_timing, new_recipe,
            s.brief_extra, s.code, newest.version + 1, s.lineage_id, 'Revision of ' || s.code || ' v' || s.version || '.', auth.uid())
    returning id into new_id;
  insert into piece_contracts (piece_id, company_id, core_question, expectations)
    select new_id, company_id, core_question, expectations from piece_contracts where piece_id = s.id;
  insert into threads (company_id, piece_id, subject) values (s.company_id, new_id, 'contract');

  -- The newest version is replaced by this one. An older one that was replaced before keeps its own link (32).
  update pieces set revised_by = new_id where id = newest.id or (id = s.id and revised_by is null);
  insert into piece_links (company_id, from_piece, to_piece, kind, created_by) values (s.company_id, s.id, new_id, 'revision', auth.uid());
  insert into piece_events (company_id, piece_id, actor, action, detail) values
    (s.company_id, s.id, auth.uid(), 'revised', new_version_of.detail || jsonb_build_object('new_version', newest.version + 1, 'new_piece', new_id)),
    (s.company_id, new_id, auth.uid(), 'piece_created', new_version_of.detail || jsonb_build_object('revision_of', s.id, 'from_version', s.version));
  return new_id;
end;
$$;
revoke all on function public.new_version_of(uuid, jsonb, jsonb) from public, anon, authenticated;

-- From 20261222000000_post_beats.sql. A separate final text is used, or named in the notes (30).
create or replace function public.revise_piece(source_piece uuid, use_current_recipe boolean, carry uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s pieces;
  r jsonb;
  new_id uuid;
  facts uuid[];
  carried integer;
  final_version text;
  one boolean;
begin
  select * into s from pieces where id = source_piece;
  if s.id is null or not is_member(s.company_id) then raise exception 'piece not found'; end if;
  r := s.recipe;
  if use_current_recipe and s.format_id is not null then
    select recipe into r from formats where id = s.format_id;
  end if;
  new_id := new_version_of(source_piece, r, jsonb_build_object('kind', 'full', 'recipe', case when use_current_recipe then 'current' else 'original' end));

  final_version := nullif(trim(s.final_text), '');
  one := (select count(*) from piece_sections where piece_id = s.id) = 1;
  update pieces set
    outline_seed = (select jsonb_agg(jsonb_build_object('heading', heading, 'purpose', purpose,
        'content', case when one then coalesce(final_version, content) else content end, 'level', level, 'depth', depth,
        'structure', structure, 'ai_draft', ai_draft, 'expectation_ids', to_jsonb(expectation_ids)) order by position)
      from piece_sections where piece_id = s.id),
    origin_notes = origin_notes || case when final_version is not null and not one
      then E'\nv' || s.version || ' was signed off with a separate final text. Compare it with the sections before you write.' else '' end
    where id = new_id;

  -- A fact that the piece and its sections share is left out when any copy of it was left out (29).
  select coalesce(array_agg(i.id), '{}') into facts from research_items i
    where i.piece_id = s.id and i.status = 'approved' and i.id = any (carry)
      and not exists (select 1 from research_items c where c.piece_id = s.id and c.status = 'approved' and c.id <> all (carry)
        and c.source_id is not distinct from i.source_id and c.card_id is not distinct from i.card_id and c.statement = i.statement and c.quote = i.quote);
  carried := carry_items(new_id, facts);
  update piece_events set detail = detail || jsonb_build_object('carried_items', carried) where piece_id = new_id and action = 'piece_created';
  perform enter_stage(new_id, 'contract');
  return new_id;
end;
$$;

-- The same references, pointing at the new copies. What has no copy is dropped (25).
create function public.moved_refs(entries jsonb, moved jsonb) returns jsonb
language sql immutable as $$
  select jsonb_agg(case when jsonb_typeof(e -> 'refs') = 'array' then jsonb_set(e, '{refs}',
      coalesce((select jsonb_agg(moved -> x order by o) from jsonb_array_elements_text(e -> 'refs') with ordinality as t(x, o) where moved ? x), '[]'::jsonb))
    else e end order by ord)
  from jsonb_array_elements(entries) with ordinality as l(e, ord)
$$;
revoke all on function public.moved_refs(jsonb, jsonb) from public, anon, authenticated;

-- A small correction (22 to 25): a new version at the writing step, with everything kept and only the named sections open.
create function public.correct_piece(source_piece uuid, open_sections uuid[] default '{}', leave_out uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s pieces;
  sec piece_sections;
  item research_items;
  new_id uuid;
  sid uuid;
  iid uuid;
  n integer;
  final_version text;
  sections jsonb := '{}';
  moved jsonb := '{}';
begin
  select * into s from pieces where id = source_piece;
  if s.id is null or not is_member(s.company_id) then raise exception 'piece not found'; end if;
  if s.stage <> 'done' then raise exception 'only finished pieces can be revised'; end if;
  select count(*) into n from piece_sections where piece_id = s.id;
  if exists (select 1 from unnest(open_sections) x where not exists (select 1 from piece_sections where id = x and piece_id = s.id)) then
    raise exception 'a section is not in this piece';
  end if;
  if n <> 1 and coalesce(cardinality(open_sections), 0) = 0 then raise exception 'name the sections to correct'; end if;
  if exists (select 1 from unnest(leave_out) x where not exists (select 1 from research_items where id = x and piece_id = s.id)) then
    raise exception 'a research item is not in this piece';
  end if;
  final_version := nullif(trim(s.final_text), '');
  if final_version is not null and n <> 1 then raise exception 'this piece was signed off with a separate final text'; end if;

  new_id := new_version_of(source_piece, s.recipe, jsonb_build_object('kind', 'correction', 'recipe', 'original'));
  update piece_contracts c set confirmed_at = o.confirmed_at, confirmed_by = o.confirmed_by
    from piece_contracts o where c.piece_id = new_id and o.piece_id = s.id;

  for sec in select * from piece_sections where piece_id = s.id order by position loop
    sid := gen_random_uuid();
    sections := sections || jsonb_build_object(sec.id::text, sid);
    insert into piece_sections (id, company_id, piece_id, position, heading, purpose, expectation_ids, status, content, ai_draft, written_by,
                                structure, level, depth)
      values (sid, s.company_id, new_id, sec.position, sec.heading, sec.purpose, sec.expectation_ids,
              case when n = 1 or sec.id = any (open_sections) then 'writing' else 'written' end,
              case when n = 1 then coalesce(final_version, sec.content) else sec.content end, sec.ai_draft, sec.written_by,
              sec.structure, sec.level, sec.depth);
  end loop;

  for item in select i.* from research_items i where i.piece_id = s.id and i.status = 'approved'
      and (i.scope = 'piece' or sections ? i.section_key)
      and not exists (select 1 from research_items o where o.id = any (leave_out) and o.source_id is not distinct from i.source_id
        and o.card_id is not distinct from i.card_id and o.statement = i.statement and o.quote = i.quote)
      order by i.created_at, i.id loop
    iid := gen_random_uuid();
    moved := moved || jsonb_build_object(item.id::text, iid);
    -- created_at stays: it gives the items their order, and so their numbers.
    insert into research_items (id, company_id, piece_id, scope, section_key, source_id, card_id, statement, quote, source_type, secondary,
                                quote_status, quote_check, quote_checked_at, status, edited, reviewed_by, reviewed_at, carried_from, created_at)
      values (iid, s.company_id, new_id, item.scope, case when item.scope = 'section' then sections ->> item.section_key end, item.source_id, item.card_id,
              item.statement, item.quote, item.source_type, item.secondary, item.quote_status, item.quote_check, item.quote_checked_at,
              'approved', item.edited, item.reviewed_by, item.reviewed_at, item.id, item.created_at);
  end loop;

  update piece_sections c set
    points = case when jsonb_typeof(o.points -> 'points') = 'array' and jsonb_array_length(o.points -> 'points') > 0
                  then jsonb_set(o.points, '{points}', moved_refs(o.points -> 'points', moved)) else o.points end,
    brief = case when jsonb_typeof(o.brief) = 'array' and jsonb_array_length(o.brief) > 0 then moved_refs(o.brief, moved) else o.brief end
    from piece_sections o where o.piece_id = s.id and c.id = (sections ->> o.id::text)::uuid;

  update piece_events set detail = detail || jsonb_build_object('carried_items', (select count(*) from jsonb_object_keys(moved)), 'opened_sections',
      (select count(*) from piece_sections where piece_id = new_id and status = 'writing'))
    where piece_id = new_id and action = 'piece_created';
  update pieces set stage = 'writing', outline_confirmed_at = now(), updated_at = now() where id = new_id;
  return new_id;
end;
$$;
revoke all on function public.correct_piece(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.correct_piece(uuid, uuid[], uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Still accurate
-- ---------------------------------------------------------------------------

-- From 20261109000000_history_repurpose.sql. A version with a newer signed-off one is not reviewed any more (18). An unfinished new
-- version replaces nothing yet.
create or replace function public.mark_reviewed(target_piece uuid, note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  newer integer;
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  if p.stage <> 'done' then raise exception 'only finished pieces are reviewed this way'; end if;
  if char_length(note) > 1000 then raise exception 'the note has at most 1000 characters'; end if;
  select max(version) into newer from pieces where company_id = p.company_id and code = p.code and stage = 'done' and version > p.version;
  if newer is not null then raise exception 'v% was replaced by v%', p.version, newer; end if;
  update pieces set last_reviewed_at = now(),
    review_due_at = (now() + make_interval(months => (select review_interval_months from companies where id = p.company_id)))::date
    where id = p.id;
  insert into piece_events (company_id, piece_id, actor, action, detail)
    values (p.company_id, p.id, auth.uid(), 'reviewed_still_current', jsonb_build_object('note', coalesce(note, '')));
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Pieces from a plan
-- ---------------------------------------------------------------------------

-- A short code for a plan as it is saved. The same plan always gives the same code (42, 45).
create function public.repurpose_plan_basis(plan uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  pl repurpose_plans;
begin
  select * into pl from repurpose_plans where id = plan;
  if pl.id is null or not is_member(pl.company_id) then raise exception 'plan not found'; end if;
  return md5(jsonb_build_array(pl.shape, pl.target_format_id, pl.source_piece_ids, pl.instructions, pl.proposal)::text);
end;
$$;
revoke all on function public.repurpose_plan_basis(uuid) from public, anon;
grant execute on function public.repurpose_plan_basis(uuid) to authenticated;

-- From 20261117000000_no_keyword_for_social.sql, with the optional basis and the checks of 48. Dropped first: with two versions, a call
-- without the new argument would fit both.
drop function public.create_from_plan(uuid, jsonb);
create function public.create_from_plan(plan uuid, entries jsonb, expected_basis text default null) returns uuid[]
language plpgsql security definer set search_path = public as $$
declare
  pl repurpose_plans;
  f formats;
  e jsonb;
  new_id uuid;
  created uuid[] := '{}';
  src uuid;
  first_src pieces;
  items uuid[];
  gaps text;
  carried integer;
begin
  select * into pl from repurpose_plans where id = plan for update;
  if pl.id is null or not is_member(pl.company_id) then raise exception 'plan not found'; end if;
  if pl.status <> 'draft' then raise exception 'this plan was already used'; end if;
  if jsonb_typeof(entries) <> 'array' or jsonb_array_length(entries) = 0 then raise exception 'the plan has no pieces to create'; end if;
  if pl.shape <> 'split' and jsonb_array_length(entries) <> 1 then raise exception 'adapt and combine create exactly one piece'; end if;
  if expected_basis is not null and expected_basis is distinct from repurpose_plan_basis(plan) then
    raise exception 'the plan changed after it was read';
  end if;
  -- The sources as they are now: one may have been deleted since the plan was made.
  if (select count(*) from pieces where id = any (pl.source_piece_ids) and company_id = pl.company_id)
     <> (select count(distinct x) from unnest(pl.source_piece_ids) x) then
    raise exception 'a source piece of this plan no longer exists';
  end if;
  if exists (select 1 from pieces where id = any (pl.source_piece_ids) and stage <> 'done') then
    raise exception 'a source piece of this plan is not signed off';
  end if;
  if exists (select 1 from jsonb_array_elements(entries) en, jsonb_array_elements_text(coalesce(en -> 'item_ids', '[]'::jsonb)) x
             where not exists (select 1 from research_items ri where ri.id = x::uuid and ri.status = 'approved' and ri.piece_id = any (pl.source_piece_ids))) then
    raise exception 'a research item of this plan is not an approved item of its sources';
  end if;
  select * into f from formats where id = pl.target_format_id;
  select * into first_src from pieces where id = pl.source_piece_ids[1];
  select string_agg('- ' || g, E'\n') into gaps from jsonb_array_elements_text(coalesce(pl.proposal -> 'gaps', '[]'::jsonb)) g;

  for e in select * from jsonb_array_elements(entries) loop
    insert into pieces (company_id, title, topic, primary_keyword, format_id, goal, audience_notes, section_timing, recipe,
                        outline_seed, origin_notes, created_by)
      values (pl.company_id, coalesce(nullif(trim(e ->> 'heading'), ''), first_src.title), coalesce(e ->> 'angle', ''),
              case when pl.shape = 'combine' or (f.recipe #>> '{brief,keyword}') = 'false' then '' else first_src.primary_keyword end,
              f.id, first_src.goal, first_src.audience_notes, coalesce(f.recipe #>> '{sections,timing}', 'just_in_time'), f.recipe,
              case when jsonb_array_length(coalesce(e -> 'sections', '[]'::jsonb)) > 0 then e -> 'sections' else null end,
              concat_ws(E'\n',
                initcap(pl.shape) || ' from ' || (select string_agg(code || ' v' || version, ', ') from pieces where id = any (pl.source_piece_ids)) || '.',
                nullif(e ->> 'notes', ''),
                case when gaps is not null then E'Gaps the sources don''t cover (research these):\n' || gaps end,
                case when pl.instructions <> '' then 'Specific requirements: ' || pl.instructions end),
              auth.uid())
      returning id into new_id;
    insert into piece_contracts (piece_id, company_id, core_question)
      values (new_id, pl.company_id, case when pl.shape = 'split' then coalesce(e ->> 'heading', '') else '' end);
    insert into threads (company_id, piece_id, subject) values (pl.company_id, new_id, 'contract');
    select coalesce(array_agg(x::uuid), '{}') into items from jsonb_array_elements_text(coalesce(e -> 'item_ids', '[]'::jsonb)) x;
    carried := carry_items(new_id, items);
    foreach src in array pl.source_piece_ids loop
      insert into piece_links (company_id, from_piece, to_piece, kind, created_by) values (pl.company_id, src, new_id, pl.shape, auth.uid());
    end loop;
    insert into piece_events (company_id, piece_id, actor, action, detail)
      values (pl.company_id, new_id, auth.uid(), 'piece_created',
              jsonb_build_object('repurpose', pl.shape, 'plan', pl.id, 'sources', pl.source_piece_ids, 'carried_items', carried));
    perform enter_stage(new_id, 'contract');
    created := created || new_id;
  end loop;
  update repurpose_plans set status = 'created', created_pieces = created where id = pl.id;
  return created;
end;
$$;
revoke all on function public.create_from_plan(uuid, jsonb, text) from public, anon;
grant execute on function public.create_from_plan(uuid, jsonb, text) to authenticated;
