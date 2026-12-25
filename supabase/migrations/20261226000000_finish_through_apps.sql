-- A piece can be finished from an AI app (docs/specs/mcp-finish-piece.md).
--
-- The history names the app for everything done through one, a draft saved through an app is recorded like one by Writ's own AI, and
-- sign-off can be tied to the exact text the writer was shown.

-- ---------------------------------------------------------------------------
-- The history names the app
-- ---------------------------------------------------------------------------

-- The name of an app by its id. The same rules as ai_app_name in 20261221000000_name_ai_apps.sql, which now uses this.
create function public.app_name_of(client text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  app text;
begin
  select nullif(left(trim(c.client_name), 40), '') into app from auth.oauth_clients c
    where c.id = nullif(client, '')::uuid and c.deleted_at is null and c.registration_type::text = 'manual';
  return coalesce(app, 'AI assistant');
exception when undefined_table or undefined_column or insufficient_privilege or invalid_text_representation then
  return 'AI assistant';
end;
$$;
revoke all on function public.app_name_of(text) from public, anon, authenticated;
create or replace function public.ai_app_name() returns text
language sql stable security definer set search_path = '' as $$ select public.app_name_of(auth.jwt() ->> 'client_id') $$;

-- The app is the one the sign-in token was issued to (client_id), not a header the caller can choose. Writ's own server functions
-- write with their own rights, so they pass on the id from the token they checked, in the entry. It is taken out again here.
create function public.note_event_app() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  client text := nullif(auth.jwt() ->> 'client_id', '');
begin
  -- Some entries hold details from the caller: a name that they put there themselves does not count.
  new.detail := coalesce(new.detail, '{}'::jsonb) - 'app';
  if request_role() = 'service_role' then client := nullif(new.detail ->> 'client_id', ''); end if;
  if client is not null then
    new.detail := (new.detail - 'client_id') || jsonb_build_object('app', app_name_of(client));
  end if;
  return new;
end;
$$;
revoke all on function public.note_event_app() from public, anon, authenticated;
create trigger piece_events_app before insert on public.piece_events
  for each row execute function public.note_event_app();

-- Writ's own AI drafts are recorded by its server function. This records the ones that an app saves.
create function public.note_app_draft() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if nullif(auth.jwt() ->> 'client_id', '') is not null then
    insert into piece_events (company_id, piece_id, actor, action, detail)
      values (new.company_id, new.piece_id, auth.uid(), 'section_ai_drafted', jsonb_build_object('section', new.id));
  end if;
  return null;
end;
$$;
revoke all on function public.note_app_draft() from public, anon, authenticated;
create trigger piece_sections_app_draft after update of ai_draft on public.piece_sections
  for each row when (new.ai_draft is not null and new.ai_draft is distinct from old.ai_draft)
  execute function public.note_app_draft();

-- ---------------------------------------------------------------------------
-- Sign off exactly the text that was shown
-- ---------------------------------------------------------------------------

-- A short code for the piece's title and its sections' headings and text. The same text always gives the same code.
create function public.piece_text_basis(target_piece uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  p pieces;
begin
  select * into p from pieces where id = target_piece;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  return md5(jsonb_build_array(p.title,
    (select coalesce(jsonb_agg(jsonb_build_array(s.heading, s.level, s.content) order by s.position, s.id), '[]'::jsonb)
       from piece_sections s where s.piece_id = target_piece))::text);
end;
$$;
revoke all on function public.piece_text_basis(uuid) from public, anon;
grant execute on function public.piece_text_basis(uuid) to authenticated;

-- As in 20261108000000_recipes.sql, with the optional basis. Dropped first: with two versions, a call without the new argument
-- would fit both.
drop function public.sign_off(uuid, text);
create function public.sign_off(target_piece uuid, final_version text default null, expected_basis text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  r jsonb;
  needs_editor boolean;
  company_record boolean;
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  r := p.recipe;
  if p.stage <> 'writing' then raise exception 'the piece isn''t ready for sign-off'; end if;
  if expected_basis is not null then
    -- No section can change between this check and the end of the sign-off.
    perform 1 from piece_sections where piece_id = target_piece order by id for update;
    if expected_basis <> piece_text_basis(target_piece) then raise exception 'the text changed after it was read'; end if;
    -- The basis covers the sections. A separate final text would be kept without the writer having seen it.
    if nullif(trim(p.final_text), '') is not null then raise exception 'a separate final version is saved with this piece; sign it off in Writ'; end if;
  end if;
  if exists (select 1 from piece_sections where piece_id = target_piece and status <> 'written') then
    raise exception 'every section must be written first';
  end if;
  if recipe_on(r, '{checks,contract}') and p.final_check is null then raise exception 'run the final contract check first'; end if;
  if recipe_on(r, '{checks,customer_approval}') and p.customer_approval is null then
    raise exception 'record the customer''s approval first';
  end if;
  select editorial_record into company_record from companies where id = p.company_id;
  needs_editor := company_record or (recipe_on(r, '{signoff,required}') and recipe_on(r, '{signoff,editor_required}'));
  if needs_editor and not is_editor(p.company_id) then raise exception 'only an editor can sign off'; end if;
  update pieces set stage = 'done', signed_off_by = auth.uid(), signed_off_at = now(),
    final_text = coalesce(nullif(trim(final_version), ''), final_text), updated_at = now()
    where id = target_piece;
  insert into piece_events (company_id, piece_id, actor, action, detail)
    values (p.company_id, target_piece, auth.uid(),
            case when recipe_on(r, '{signoff,required}') or company_record then 'signed_off' else 'marked_done' end,
            jsonb_build_object('final_text_pasted', final_version is not null));
end;
$$;
revoke all on function public.sign_off(uuid, text, text) from public, anon;
grant execute on function public.sign_off(uuid, text, text) to authenticated;
