-- A source that the writer has seen and agreed to can be added while a section is being written (docs/specs/mcp-late-source.md).
--
-- add_research_findings as in 20261127000000_add_research_findings.sql, with one more argument, `approved`. Dropped first: with two
-- versions, a call without the new argument would fit both.

drop function public.add_research_findings(uuid, jsonb, uuid, boolean, boolean);
create function public.add_research_findings(target_piece uuid, findings jsonb, target_section uuid default null,
                                             auto boolean default false, gap_search boolean default false,
                                             approved boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  s piece_sections;
  f jsonb;
  src_id uuid;
  src_url text;
  src_title text;
  item_id uuid;
  item_ids uuid[] := '{}';
  new_sources int := 0;
  n int;
  mode text;
  to_piece boolean;
  to_section boolean;
  is_new boolean;
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;

  if jsonb_typeof(findings) is distinct from 'array' then raise exception 'findings must be a list'; end if;
  n := jsonb_array_length(findings);
  if n = 0 then raise exception 'no findings to add'; end if;
  if n > 20 then raise exception 'add at most 20 findings at a time'; end if;

  -- With `approved`, the stage below decides: a format can have no scope step.
  if not approved and not exists (select 1 from piece_contracts where piece_id = p.id and confirmed_at is not null) then
    raise exception 'confirm the reader contract before researching';
  end if;
  -- A source that the writer agreed to is their own source, so a format without web search takes it too.
  if not recipe_on(p.recipe, '{research,web_search}') and not (approved and recipe_on(p.recipe, '{research,manual}')) then
    raise exception 'research by search is switched off for this piece';
  end if;

  if target_section is not null then
    select * into s from piece_sections where id = target_section and piece_id = p.id;
    if s.id is null then raise exception 'section not found'; end if;
    if approved then
      if p.stage <> 'writing' then raise exception 'this piece is not being written'; end if;
      if s.status = 'written' then raise exception 'this section is marked as written; open it again first'; end if;
    elsif not recipe_on(p.recipe, '{sections,research}') then raise exception 'section research is switched off for this piece';
    elsif auto then
      if s.status not in ('research', 'brief') then raise exception 'this section is already being written'; end if;
    else
      if s.status <> 'research' then raise exception 'this section''s research is already finished'; end if;
      if p.section_timing = 'just_in_time' and exists (
        select 1 from piece_sections where piece_id = p.id and position < s.position and status <> 'written'
      ) then
        raise exception 'write the earlier sections first (this piece researches one section at a time)';
      end if;
    end if;
  else
    if not recipe_on(p.recipe, '{research,enabled}') then raise exception 'research is switched off for this piece'; end if;
    if p.stage <> 'research' and not (gap_search and p.stage = 'outline' and p.outline_confirmed_at is null) then
      raise exception 'piece-level research is finished';
    end if;
  end if;

  -- Where the draft and the checks look for it: with the piece when it is one section, with the section when sections have their own
  -- research, and in both when there are several sections without research of their own.
  mode := coalesce(p.recipe #>> '{outline,mode}', 'free');
  to_section := s.id is not null and not (approved and mode in ('off', 'beats'));
  to_piece := s.id is null or (approved and (mode in ('off', 'beats') or not recipe_on(p.recipe, '{sections,research}')));

  for f in select * from jsonb_array_elements(findings) loop
    src_url := btrim(coalesce(f->>'url', ''));
    src_title := left(btrim(coalesce(f->>'title', '')), 300);
    if src_url !~* '^https?://[^\s]+$' or length(src_url) > 2000 then
      raise exception 'each finding needs a valid http(s) url';
    end if;
    if length(btrim(coalesce(f->>'statement', ''))) not between 1 and 1200 then
      raise exception 'each finding needs a statement of 1 to 1200 characters';
    end if;
    if coalesce(f->>'source_type', '') not in ('original_research', 'official', 'practitioner', 'critical', 'data', 'web', 'serp') then
      raise exception 'source_type must be one of original_research, official, practitioner, critical, data, web, serp';
    end if;

    select id into src_id from sources where company_id = p.company_id and url = src_url;
    if src_id is null then
      insert into sources (company_id, url, title, published, origin, created_by)
        values (p.company_id, src_url, coalesce(nullif(src_title, ''), src_url), left(coalesce(f->>'published', ''), 100),
                'search', auth.uid())
        returning id into src_id;
      new_sources := new_sources + 1;
      insert into piece_events (company_id, piece_id, actor, action, detail)
        values (p.company_id, p.id, auth.uid(), 'source_added', jsonb_build_object('source', src_id, 'url', src_url, 'via', 'client'));
    end if;

    -- An agreed source that is there already is not added twice, so the same call again changes nothing.
    is_new := false;
    if to_piece then
      select i.id into item_id from research_items i where approved and i.piece_id = p.id and i.scope = 'piece'
        and i.source_id = src_id and i.statement = btrim(f->>'statement') and i.status = 'approved' limit 1;
      if item_id is null then
        insert into research_items (company_id, piece_id, scope, source_id, statement, quote, source_type, secondary, quote_status,
                                    status, reviewed_by, reviewed_at)
          values (p.company_id, p.id, 'piece', src_id, btrim(f->>'statement'), left(coalesce(f->>'quote', ''), 2000), f->>'source_type',
                  coalesce((f->>'secondary')::boolean, false), 'unverified',
                  case when approved then 'approved' else 'unreviewed' end, case when approved then auth.uid() end, case when approved then now() end)
          returning id into item_id;
        is_new := true;
      end if;
    end if;
    -- The section's own item last: its id is the one that the caller gets.
    if to_section then
      select i.id into item_id from research_items i where approved and i.piece_id = p.id and i.scope = 'section' and i.section_key = s.id::text
        and i.source_id = src_id and i.statement = btrim(f->>'statement') and i.status = 'approved' limit 1;
      if item_id is null then
        insert into research_items (company_id, piece_id, scope, section_key, source_id, statement, quote, source_type, secondary, quote_status,
                                    status, reviewed_by, reviewed_at)
          values (p.company_id, p.id, 'section', s.id::text, src_id, btrim(f->>'statement'), left(coalesce(f->>'quote', ''), 2000), f->>'source_type',
                  coalesce((f->>'secondary')::boolean, false), 'unverified',
                  case when approved then 'approved' else 'unreviewed' end, case when approved then auth.uid() end, case when approved then now() end)
          returning id into item_id;
        is_new := true;
      end if;
    end if;
    if approved and is_new then
      insert into piece_events (company_id, piece_id, actor, action, detail)
        values (p.company_id, p.id, auth.uid(), 'research_approved', jsonb_build_object('item', item_id, 'edited', false, 'from', 'late_source'));
    end if;
    item_ids := item_ids || item_id;
  end loop;

  insert into piece_events (company_id, piece_id, actor, action, detail)
    values (p.company_id, p.id, auth.uid(), 'research_searched',
            jsonb_build_object('items', n, 'added', n, 'via', 'client', 'section', s.id));
  return jsonb_build_object('added', n, 'new_sources', new_sources, 'item_ids', to_jsonb(item_ids));
end;
$$;
revoke all on function public.add_research_findings(uuid, jsonb, uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.add_research_findings(uuid, jsonb, uuid, boolean, boolean, boolean) to authenticated;
