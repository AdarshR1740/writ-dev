-- Image prompts can now also be written by Claude through the MCP server. A prompt written that way is AI-written, not a
-- writer's edit, so the "edited" flag must not be set for it. The earlier migration is already applied, so this adds a new
-- function signature (a fourth argument, p_by_ai) in place of the old one. The web app still calls it with three arguments.

drop function if exists public.save_image_prompts(uuid, jsonb, text);

create function public.save_image_prompts(
  p_piece uuid,
  p_variants jsonb,
  p_format text default null,
  p_by_ai boolean default false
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

    if old_v is not null and (old_v ->> 'prompt') is not distinct from v_prompt then
      -- Unchanged text keeps whatever flag it had.
      v_edited := coalesce((old_v ->> 'edited')::boolean, false);
    elsif p_by_ai then
      -- New or changed text written by the AI is not a writer's edit.
      v_edited := false;
    elsif old_v is not null then
      v_edited := true;
    else
      v_edited := false;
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
    'generated_at', case when p_by_ai then to_jsonb(now()) #>> '{}' else coalesce(p.image_prompts ->> 'generated_at', to_jsonb(now()) #>> '{}') end,
    'model', case when p_by_ai then 'claude (MCP)' else coalesce(p.image_prompts ->> 'model', 'manual') end,
    'cost_usd', coalesce(p.image_prompts -> 'cost_usd', to_jsonb(0))
  );

  update pieces set image_prompts = result, updated_at = now() where id = p_piece;
  return result;
end;
$$;

grant execute on function public.save_image_prompts(uuid, jsonb, text, boolean) to authenticated;
revoke execute on function public.save_image_prompts(uuid, jsonb, text, boolean) from public, anon;
