-- Beats: a light outline for posts. Spec: docs/specs/post-beats.md.
-- A format whose outline mode is 'beats' makes one section, without headings, planned as an ordered list of beats in
-- piece_sections.structure: [{"type": "beat", "name": "Hook", "note": "what goes there"}, ...].
-- Existing formats and pieces are not changed. Each function below is its latest version plus what beats need.

-- Every scope point of a piece, in order: what a one-section piece owes its reader.
create function public.scope_point_ids(target_piece uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(e ->> 'id' order by ord), '{}')
    from piece_contracts c, jsonb_array_elements(c.expectations) with ordinality as t(e, ord) where c.piece_id = target_piece
$$;
revoke execute on function public.scope_point_ids(uuid) from public, anon, authenticated;

-- A piece with no outline step now also gets the current scope points when its scope was changed after its section was made
-- (it kept the old ones before).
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
        insert into piece_sections (company_id, piece_id, position, heading, expectation_ids, content, status)
          values (p.company_id, p.id, 1, p.title, coalesce(exp_ids, '{}'),
                  coalesce((select string_agg(seed_el ->> 'content', E'\n\n') from jsonb_array_elements(coalesce(p.outline_seed, '[]'::jsonb)) seed_el), ''),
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
        insert into piece_sections (company_id, piece_id, position, heading, expectation_ids, structure, content, status)
          values (p.company_id, p.id, 1, p.title, scope_point_ids(p.id), beats,
                  coalesce((select string_agg(seed_el ->> 'content', E'\n\n') from jsonb_array_elements(coalesce(p.outline_seed, '[]'::jsonb)) seed_el), ''),
                  first_section_status(r));
      end if;
    elsif not exists (select 1 from piece_sections where piece_id = p.id) then
      if p.outline_seed is not null and jsonb_array_length(p.outline_seed) > 0 then
        for h in select * from jsonb_array_elements(p.outline_seed) loop
          i := i + 1;
          -- Sub-headings come back only into a free outline; any other outline gets main headings alone.
          insert into piece_sections (company_id, piece_id, position, heading, purpose, content, status, level, depth)
            values (p.company_id, p.id, i, coalesce(h ->> 'heading', 'Section ' || i), coalesce(h ->> 'purpose', ''),
                    coalesce(h ->> 'content', ''), first_section_status(r),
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

-- From 20261203000000_save_outline_removes_section_research.sql.
create or replace function public.save_outline(target_piece uuid, sections jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  s jsonb;
  i integer := 0;
  sid uuid;
  keep uuid[] := '{}';
  lvl smallint;
  dpt text;
  beats jsonb;
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  if p.outline_confirmed_at is not null then raise exception 'the outline is confirmed; reopen it first'; end if;
  if jsonb_typeof(sections) <> 'array' then raise exception 'sections must be a list'; end if;
  if p.recipe #>> '{outline,mode}' = 'beats' then
    -- A post has one section, and saving its plan changes only its beats. The row is never replaced: that would delete the text.
    if jsonb_array_length(sections) <> 1 then raise exception 'a post has exactly one section'; end if;
    s := sections -> 0;
    if jsonb_typeof(s -> 'structure') is distinct from 'array' then raise exception 'beats must be a list'; end if;
    select jsonb_agg(jsonb_build_object('type', 'beat', 'name', trim(coalesce(b ->> 'name', '')), 'note', trim(coalesce(b ->> 'note', ''))) order by ord)
      into beats from jsonb_array_elements(s -> 'structure') with ordinality as t(b, ord)
      where trim(coalesce(b ->> 'name', '')) <> '' or trim(coalesce(b ->> 'note', '')) <> '';
    if jsonb_array_length(beats) > 8 then raise exception 'a post can have at most 8 beats'; end if;
    if exists (select 1 from jsonb_array_elements(beats) b where length(b ->> 'name') > 60) then
      raise exception 'a beat name can have at most 60 characters';
    end if;
    if exists (select 1 from jsonb_array_elements(beats) b where length(b ->> 'note') > 300) then
      raise exception 'a beat line can have at most 300 characters';
    end if;
    update piece_sections set structure = beats where piece_id = target_piece;
    if not found then raise exception 'this post has no section yet; finish the earlier steps first'; end if;
    return;
  end if;
  for s in select * from jsonb_array_elements(sections) loop
    i := i + 1;
    sid := null;
    lvl := nullif(trim(s ->> 'level'), '')::smallint;
    if lvl is not null and lvl not in (2, 3) then raise exception 'a heading level is 2 or 3'; end if;
    dpt := nullif(trim(s ->> 'depth'), '');
    if dpt is not null and dpt not in ('short', 'standard', 'deep') then raise exception 'depth is short, standard or deep'; end if;
    if (s ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select id into sid from piece_sections where id = (s ->> 'id')::uuid and piece_id = target_piece;
    end if;
    if sid is not null then
      update piece_sections set
        position = i,
        heading = trim(s ->> 'heading'),
        purpose = coalesce(s ->> 'purpose', ''),
        expectation_ids = coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(s -> 'expectation_ids', '[]'::jsonb)) x), '{}'),
        structure = case when jsonb_typeof(s -> 'structure') = 'array' and jsonb_array_length(s -> 'structure') > 0 then s -> 'structure' end,
        level = coalesce(lvl, level),
        depth = coalesce(dpt, depth)
        where id = sid;
    else
      insert into piece_sections (company_id, piece_id, position, heading, purpose, expectation_ids, structure, status, level, depth)
        values (p.company_id, target_piece, i, trim(s ->> 'heading'), coalesce(s ->> 'purpose', ''),
                coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(s -> 'expectation_ids', '[]'::jsonb)) x), '{}'),
                case when jsonb_typeof(s -> 'structure') = 'array' and jsonb_array_length(s -> 'structure') > 0 then s -> 'structure' end,
                first_section_status(p.recipe), coalesce(lvl, 2), coalesce(dpt, 'standard'))
        returning id into sid;
    end if;
    keep := keep || sid;
  end loop;
  -- A section that is removed takes its own research with it: the items are keyed by the section's id with no foreign key,
  -- so nothing else would delete them and they would stay in the piece for good.
  delete from research_items where piece_id = target_piece and scope = 'section'
    and section_key in (select id::text from piece_sections where piece_id = target_piece and id <> all (keep));
  delete from piece_sections where piece_id = target_piece and id <> all (keep);
  -- Sub-headings only in a free outline, and never before the first main heading. Raising undoes the whole save.
  if exists (select 1 from piece_sections where piece_id = target_piece and level = 3) then
    if p.recipe #>> '{outline,mode}' is distinct from 'free' then raise exception 'sub-headings are only available in a free outline'; end if;
    if (select level from piece_sections where piece_id = target_piece order by position limit 1) = 3 then
      raise exception 'the outline has to start with a main heading';
    end if;
  end if;
end;
$$;

-- From 20261108000000_recipes.sql.
create or replace function public.confirm_outline(target_piece uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  n integer;
  beats jsonb;
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  if p.stage <> 'outline' then raise exception 'finish the earlier steps first'; end if;
  if p.recipe #>> '{contract,mode}' <> 'off'
     and not exists (select 1 from piece_contracts where piece_id = target_piece and confirmed_at is not null) then
    raise exception 'confirm the reader contract first (it was edited after research)';
  end if;
  select count(*) into n from piece_sections where piece_id = target_piece;
  if n = 0 then raise exception 'add at least one section first'; end if;
  if p.recipe #>> '{outline,mode}' = 'beats' then
    if n <> 1 then raise exception 'a post has exactly one section'; end if;
    -- Beats nobody filled in are left out. The post owes every point of the scope as it is now.
    select jsonb_agg(b order by ord) into beats
      from piece_sections ps, jsonb_array_elements(coalesce(ps.structure, '[]'::jsonb)) with ordinality as t(b, ord)
      where ps.piece_id = target_piece and trim(coalesce(b ->> 'note', '')) <> '';
    if beats is null then raise exception 'fill in at least one beat first'; end if;
    if exists (select 1 from jsonb_array_elements(beats) b where trim(coalesce(b ->> 'name', '')) = '') then
      raise exception 'give every beat a name first';
    end if;
    update piece_sections set structure = beats, expectation_ids = scope_point_ids(target_piece) where piece_id = target_piece;
  end if;
  update pieces set outline_confirmed_at = now(), stage = 'writing', updated_at = now() where id = target_piece;
  insert into piece_events (company_id, piece_id, actor, action, detail)
    values (p.company_id, target_piece, auth.uid(), 'outline_confirmed', jsonb_build_object('sections', n));
end;
$$;

-- A revision's seed now carries each section's plan, so a post starts from its own beats.
create or replace function public.revise_piece(source_piece uuid, use_current_recipe boolean, carry uuid[] default '{}') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s pieces;
  r jsonb;
  new_id uuid;
  latest integer;
  sec piece_sections;
begin
  select * into s from pieces where id = source_piece;
  if s.id is null or not is_member(s.company_id) then raise exception 'piece not found'; end if;
  if s.stage <> 'done' then raise exception 'only finished pieces can be revised'; end if;
  r := s.recipe;
  if use_current_recipe and s.format_id is not null then
    select recipe into r from formats where id = s.format_id;
  end if;
  select max(version) into latest from pieces where company_id = s.company_id and code = s.code;

  insert into pieces (company_id, title, topic, primary_keyword, format_id, goal, audience_notes, section_timing, recipe,
                      brief_extra, code, version, lineage_id, outline_seed, origin_notes, created_by)
    values (s.company_id, s.title, s.topic, s.primary_keyword, s.format_id, s.goal, s.audience_notes, s.section_timing, r,
            s.brief_extra, s.code, latest + 1, s.lineage_id,
            (select jsonb_agg(jsonb_build_object('heading', heading, 'purpose', purpose, 'content', content, 'level', level, 'depth', depth, 'structure', structure) order by position)
               from piece_sections where piece_id = s.id),
            'Revision of ' || s.code || ' v' || s.version || '.', auth.uid())
    returning id into new_id;

  insert into piece_contracts (piece_id, company_id, core_question, expectations)
    select new_id, company_id, core_question, expectations from piece_contracts where piece_id = s.id;
  insert into threads (company_id, piece_id, subject) values (s.company_id, new_id, 'contract');
  perform carry_items(new_id, carry);

  update pieces set revised_by = new_id where id = s.id;
  insert into piece_links (company_id, from_piece, to_piece, kind, created_by) values (s.company_id, s.id, new_id, 'revision', auth.uid());
  insert into piece_events (company_id, piece_id, actor, action, detail) values
    (s.company_id, s.id, auth.uid(), 'revised', jsonb_build_object('new_version', latest + 1, 'new_piece', new_id)),
    (s.company_id, new_id, auth.uid(), 'piece_created',
     jsonb_build_object('revision_of', s.id, 'from_version', s.version, 'recipe', case when use_current_recipe then 'current' else 'original' end,
                        'carried_items', coalesce(array_length(carry, 1), 0)));
  perform enter_stage(new_id, 'contract');
  return new_id;
end;
$$;

-- From 20261123000000_alignment_fixes_checks.sql: a post cannot be given a second section.
create or replace function public.apply_alignment_fixes(target_piece uuid, fixes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  c piece_contracts;
  reject_ids uuid[];
  before_items jsonb;
  before_exps jsonb;
  before_sections jsonb;
  new_exps jsonb;
  v_edit jsonb;
  v_add jsonb;
  v_sec jsonb;
  v_rem text;
  removed_ids text[] := '{}';
  added_sections uuid[] := '{}';
  max_exp integer;
  pos integer;
  sid uuid;
  item_ids uuid[];
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  if p.stage <> 'outline' or p.outline_confirmed_at is not null then
    raise exception 'fixes apply before the outline is confirmed';
  end if;
  if jsonb_typeof(fixes) <> 'object' then raise exception 'fixes must be an object'; end if;

  select * into c from piece_contracts where piece_id = target_piece for update;
  before_exps := c.expectations;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'expectation_ids', expectation_ids)), '[]'::jsonb)
    into before_sections from piece_sections where piece_id = target_piece;

  -- Research: reject what is off the topic. The item stays, so it can be approved again.
  select coalesce(array_agg(x::uuid), '{}') into reject_ids
    from jsonb_array_elements_text(coalesce(fixes -> 'reject_items', '[]'::jsonb)) x;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'status', status)), '[]'::jsonb) into before_items
    from research_items where id = any (reject_ids) and piece_id = target_piece and scope = 'piece' and status = 'approved';
  update research_items set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
    where id = any (reject_ids) and piece_id = target_piece and scope = 'piece' and status = 'approved';

  -- Scope: reword, remove and add points. The scope is confirmed again afterwards.
  new_exps := c.expectations;
  for v_edit in select * from jsonb_array_elements(coalesce(fixes -> 'edit_points', '[]'::jsonb)) loop
    if trim(coalesce(v_edit ->> 'text', '')) = '' then raise exception 'a scope point can''t be empty'; end if;
    if not exists (select 1 from jsonb_array_elements(new_exps) e where e ->> 'id' = v_edit ->> 'id') then
      raise exception 'That scope point is no longer there. Run the check again.';
    end if;
    select coalesce(jsonb_agg(
      case when x ->> 'id' = v_edit ->> 'id' then jsonb_set(x, '{text}', to_jsonb(trim(v_edit ->> 'text'))) else x end
      order by ord), '[]'::jsonb)
      into new_exps from jsonb_array_elements(new_exps) with ordinality as t(x, ord);
  end loop;
  for v_rem in select * from jsonb_array_elements_text(coalesce(fixes -> 'remove_points', '[]'::jsonb)) loop
    if not exists (select 1 from jsonb_array_elements(new_exps) e where e ->> 'id' = v_rem) then
      raise exception 'That scope point is no longer there. Run the check again.';
    end if;
    select coalesce(jsonb_agg(x order by ord), '[]'::jsonb)
      into new_exps from jsonb_array_elements(new_exps) with ordinality as t(x, ord) where x ->> 'id' <> v_rem;
    removed_ids := removed_ids || v_rem;
  end loop;
  for v_add in select * from jsonb_array_elements(coalesce(fixes -> 'add_points', '[]'::jsonb)) loop
    if trim(coalesce(v_add ->> 'text', '')) = '' or trim(coalesce(v_add ->> 'id', '')) = '' then
      raise exception 'a new scope point needs an id and some text';
    end if;
    if exists (select 1 from jsonb_array_elements(new_exps) e where e ->> 'id' = v_add ->> 'id') then
      raise exception 'A new scope point has an id that is already taken. Propose the fixes again.';
    end if;
    new_exps := new_exps || jsonb_build_array(jsonb_build_object('id', v_add ->> 'id', 'text', trim(v_add ->> 'text')));
  end loop;
  if new_exps is distinct from before_exps then
    max_exp := case when p.recipe #>> '{contract,mode}' = 'lite' then 2 else 7 end;
    if jsonb_array_length(new_exps) = 0 then raise exception 'the scope needs at least one point'; end if;
    if jsonb_array_length(new_exps) > max_exp then raise exception 'this format allows at most % scope points', max_exp; end if;
    update piece_contracts set expectations = new_exps where piece_id = target_piece;
    if cardinality(removed_ids) > 0 then
      update piece_sections set expectation_ids = coalesce(
        (select array_agg(y) from unnest(expectation_ids) y where y <> all (removed_ids)), '{}')
        where piece_id = target_piece;
    end if;
    perform confirm_contract(target_piece);
  end if;

  -- Outline: new sections go at the end; the writer can move them.
  if jsonb_array_length(coalesce(fixes -> 'add_sections', '[]'::jsonb)) > 0 then
    if p.recipe #>> '{outline,mode}' in ('off', 'beats') then raise exception 'this format has no outline sections'; end if;
    select coalesce(max(position), 0) into pos from piece_sections where piece_id = target_piece;
    for v_sec in select * from jsonb_array_elements(fixes -> 'add_sections') loop
      if trim(coalesce(v_sec ->> 'heading', '')) = '' then raise exception 'a section needs a heading'; end if;
      if exists (
        select 1 from jsonb_array_elements_text(coalesce(v_sec -> 'expectation_ids', '[]'::jsonb)) x
        where not exists (select 1 from jsonb_array_elements(new_exps) e where e ->> 'id' = x)
      ) then
        raise exception 'a section points at a scope point that does not exist';
      end if;
      pos := pos + 1;
      insert into piece_sections (company_id, piece_id, position, heading, purpose, expectation_ids, status)
        values (p.company_id, target_piece, pos, trim(v_sec ->> 'heading'), trim(coalesce(v_sec ->> 'purpose', '')),
                coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(v_sec -> 'expectation_ids', '[]'::jsonb)) x), '{}'),
                first_section_status(p.recipe))
        returning id into sid;
      added_sections := added_sections || sid;
    end loop;
  end if;

  insert into piece_events (company_id, piece_id, actor, action, detail)
    values (p.company_id, target_piece, auth.uid(), 'alignment_fixes_applied',
            jsonb_build_object('rejected', jsonb_array_length(before_items),
                               'edited', jsonb_array_length(coalesce(fixes -> 'edit_points', '[]'::jsonb)),
                               'removed', cardinality(removed_ids),
                               'added_points', jsonb_array_length(coalesce(fixes -> 'add_points', '[]'::jsonb)),
                               'added_sections', cardinality(added_sections)));

  select coalesce(array_agg((x ->> 'id')::uuid), '{}') into item_ids from jsonb_array_elements(before_items) x;
  return jsonb_build_object('items', before_items, 'expectations', before_exps, 'sections', before_sections,
                            'added_sections', to_jsonb(added_sections),
                            'after', alignment_state(target_piece, item_ids, added_sections));
end;
$$;
