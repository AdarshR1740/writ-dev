-- Image prompts: an optional workflow step after writing and before sign-off.
-- AI writes 3 tool-neutral image prompts (literal, metaphor, graphic) from the idea,
-- the caption and the Visual style document.

-- Keep in sync with LONG_FORM in web/src/lib/recipes.ts (a test checks it).
create or replace function public.default_recipe() returns jsonb
language sql immutable as $$
  select '{"base":"long_form","brief":{"keyword":true,"goal":true,"audience":true,"customer":false,"offer":false},"contract":{"mode":"full","ai_thread":true},"research":{"enabled":true,"web_search":true,"max_searches":6,"serp":true,"cards":true,"library":true,"manual":true,"review":true},"analysis":{"enabled":true,"gaps":true,"contract_suggestions":true},"outline":{"mode":"free","template":[],"ai_thread":true,"seo_geo_check":true},"sections":{"research":true,"timing":"just_in_time","reuse_piece_items":true,"brief":true},"writing":{"ai_draft":true},"image_prompts":{"enabled":false},"checks":{"grammar":true,"fact":true,"contract":true,"seo":true,"geo":true,"customer_approval":false},"signoff":{"required":true,"editor_required":false,"final_paste":true,"learn":true}}'::jsonb
$$;

-- Add image_prompts column to pieces table
alter table public.pieces add column if not exists image_prompts jsonb;

-- Save image prompts with caller verification and edited-flag updates
create or replace function public.save_image_prompts(
  p_piece uuid,
  p_variants jsonb,
  p_format text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  old_variants jsonb;
  new_variants jsonb := '[]'::jsonb;
  v jsonb;
  old_v jsonb;
  v_kind text;
  v_prompt text;
  v_shows text;
  v_edited boolean;
  fmt text;
  result jsonb;
begin
  select * into p from pieces where id = p_piece for update;
  if p.id is null or not is_member(p.company_id) then
    raise exception 'piece not found';
  end if;
  if p.stage = 'done' then
    raise exception 'this piece is signed off; its image prompts can no longer be edited. Revise it instead';
  end if;
  if jsonb_typeof(p_variants) <> 'array' then
    raise exception 'variants must be a list';
  end if;
  if jsonb_array_length(p_variants) < 1 or jsonb_array_length(p_variants) > 3 then
    raise exception 'send 1 to 3 variants';
  end if;
  if p_format is not null and p_format not in ('4:5', '1:1') then
    raise exception 'format must be 4:5 or 1:1';
  end if;

  old_variants := coalesce(p.image_prompts -> 'variants', '[]'::jsonb);
  fmt := coalesce(p_format, p.image_prompts ->> 'format', '4:5');

  for v in select * from jsonb_array_elements(p_variants) loop
    v_kind := v ->> 'kind';
    v_prompt := coalesce(v ->> 'prompt', '');
    v_shows := coalesce(v ->> 'shows', '');
    if v_kind is null or v_kind not in ('literal', 'metaphor', 'graphic') then
      raise exception 'kind must be literal, metaphor or graphic';
    end if;
    if length(v_prompt) > 4000 then
      raise exception 'a prompt can be at most 4000 characters';
    end if;
    if length(v_shows) > 300 then
      raise exception 'the "shows" text can be at most 300 characters';
    end if;
    if exists (select 1 from jsonb_array_elements(new_variants) nv where nv ->> 'kind' = v_kind) then
      raise exception 'each kind can appear only once';
    end if;

    select elem into old_v
      from jsonb_array_elements(old_variants) elem
      where elem ->> 'kind' = v_kind
      limit 1;

    if old_v is not null and (old_v ->> 'prompt') is distinct from v_prompt then
      v_edited := true;
    else
      v_edited := coalesce((old_v ->> 'edited')::boolean, false);
    end if;

    new_variants := new_variants || jsonb_build_array(jsonb_build_object(
      'kind', v_kind,
      'shows', v_shows,
      'prompt', v_prompt,
      'edited', v_edited
    ));
  end loop;

  result := jsonb_build_object(
    'format', fmt,
    'variants', new_variants,
    'generated_at', coalesce(p.image_prompts ->> 'generated_at', to_jsonb(now()) #>> '{}'),
    'model', coalesce(p.image_prompts ->> 'model', 'manual'),
    'cost_usd', coalesce(p.image_prompts -> 'cost_usd', to_jsonb(0))
  );

  update pieces set image_prompts = result, updated_at = now() where id = p_piece;
  return result;
end;
$$;

grant execute on function public.save_image_prompts(uuid, jsonb, text) to authenticated;
revoke execute on function public.save_image_prompts(uuid, jsonb, text) from public, anon;

-- Update context_documents.kind check constraint to allow 'visual_style'
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.context_documents'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%core_voice%'
  loop
    execute 'alter table public.context_documents drop constraint ' || quote_ident(c_name);
  end loop;
end;
$$;

alter table public.context_documents
  add constraint context_documents_kind_check
  check (kind in ('icp', 'positioning', 'strategy_notes', 'core_voice', 'format_profile', 'visual_style'));

-- Redefine create_company to seed 'visual_style'
create or replace function public.create_company(company_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into profiles (id, email, display_name)
    select u.id, u.email, coalesce(u.raw_user_meta_data ->> 'display_name', split_part(u.email, '@', 1))
    from auth.users u where u.id = auth.uid()
    on conflict (id) do nothing;
  insert into companies (name, created_by) values (trim(company_name), auth.uid()) returning id into new_id;
  insert into memberships (company_id, user_id, role) values (new_id, auth.uid(), 'editor');
  insert into context_documents (company_id, kind)
    select new_id, k from unnest(array['icp', 'positioning', 'strategy_notes', 'core_voice', 'visual_style']) as k;
  return new_id;
end;
$$;

-- Backfill one visual_style row (format_id null) for existing companies lacking one
insert into public.context_documents (company_id, kind)
select c.id, 'visual_style'
from public.companies c
where not exists (
  select 1 from public.context_documents cd
  where cd.company_id = c.id and cd.kind = 'visual_style' and cd.format_id is null
);

-- Keep the Visual style document out of search_material (it has no page to link to).
create or replace function public.search_material(
  target_company uuid,
  q text,
  n integer default 12,
  only_kinds text[] default null,
  exclude_code text default null
) returns table (kind text, ref_id uuid, piece_id uuid, label text, title text, body text, path text, rank real)
language plpgsql stable security definer set search_path = public as $$
declare
  query tsquery;
  words text;
begin
  if not (is_member(target_company) or auth.role() = 'service_role') then raise exception 'not allowed'; end if;
  select string_agg(distinct w, ' | ') into words
    from regexp_split_to_table(lower(coalesce(q, '')), '[^a-z0-9]+') w
    where length(w) >= 3;
  if words is null then return; end if;
  query := to_tsquery('english', words);
  if query is null or numnode(query) = 0 then return; end if;

  return query
  with passages as (
    -- Finished pieces, current versions only, by paragraph.
    select 'piece'::text as kind, s.id as ref_id, p.id as piece_id, p.code || ' v' || p.version as label,
           p.title || case when s.heading <> '' and s.heading <> p.title then ': ' || s.heading else '' end as title,
           para as body, '/pieces/' || p.id as path
      from piece_sections s join pieces p on p.id = s.piece_id,
           regexp_split_to_table(s.content, E'\n\\s*\n') para
     where p.company_id = target_company and p.stage = 'done' and p.revised_by is null
       and (exclude_code is null or p.code <> exclude_code) and length(trim(para)) > 30
    union all
    select 'card', c.id, null, case when c.type = 'data_point' then 'Data point' else 'Insight card' end,
           c.claim,
           concat_ws(' ', c.claim, nullif(c.detail, ''),
             case when c.value is not null then concat_ws(' ', c.value, c.unit, c.period) end,
             nullif(concat_ws(', ', nullif(c.source_who, ''), nullif(c.source_where, ''), nullif(c.source_date, '')), '')),
           case when c.type = 'data_point' then '/data' else '/insights' end
      from cards c where c.company_id = target_company
    union all
    select 'house', d.id, null, 'House file',
           case d.kind when 'icp' then 'Ideal customer profile' when 'positioning' then 'Positioning'
             when 'strategy_notes' then 'Strategy notes' when 'core_voice' then 'Core voice' else 'Format profile' end,
           para,
           case d.kind when 'icp' then '/setup/icp' when 'positioning' then '/setup/positioning'
             when 'strategy_notes' then '/setup/strategy-notes' when 'core_voice' then '/setup/voice'
             else '/formats/' || d.format_id end
      from context_documents d, regexp_split_to_table(d.content, E'\n\\s*\n') para
     where d.company_id = target_company and d.kind <> 'visual_style' and length(trim(para)) > 30
    union all
    select 'research', r.id, p.id, 'Research · ' || p.code,
           coalesce(nullif(src.title, ''), 'Approved finding'),
           concat_ws(' ', r.statement, nullif(r.quote, '')),
           '/pieces/' || p.id
      from research_items r join pieces p on p.id = r.piece_id left join sources src on src.id = r.source_id
     where r.company_id = target_company and r.status = 'approved'
       and (exclude_code is null or p.code <> exclude_code)
    union all
    select 'library', src.id, null, 'Library', coalesce(nullif(src.title, ''), src.url, 'Source'), para, '/library'
      from sources src, regexp_split_to_table(coalesce(src.snapshot, ''), E'\n\\s*\n') para
     where src.company_id = target_company and src.in_library and length(trim(para)) > 60
  ),
  ranked as (
    select x.*, ts_rank(to_tsvector('english', x.body || ' ' || x.title), query) as rank
      from passages x
     where (only_kinds is null or x.kind = any (only_kinds))
       and to_tsvector('english', x.body || ' ' || x.title) @@ query
  )
  select ranked.kind, ranked.ref_id, ranked.piece_id, ranked.label, ranked.title, left(ranked.body, 1200), ranked.path, ranked.rank
    from ranked order by ranked.rank desc limit greatest(1, least(n, 40));
end;
$$;
grant execute on function public.search_material(uuid, text, integer, text[], text) to authenticated;
revoke execute on function public.search_material(uuid, text, integer, text[], text) from anon;
