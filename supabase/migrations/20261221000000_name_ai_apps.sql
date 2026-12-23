-- Edit locks and step versions name the AI app that is connected ("Antigravity (for Priya)"), instead of calling every app Claude.
--
-- The name comes from the OAuth app the request's token was issued to, as an admin named it in Supabase (Authentication, OAuth Apps).
-- An app that says its own name when it connects is not believed. Older rows keep the label they were saved with.

-- The name of the connected AI app. "AI assistant" when the token has no app (the local connector signs in as the writer), when the
-- app is gone or registered itself, or when the app list cannot be read: a missing name must never stop a save.
create function public.ai_app_name() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  app text;
begin
  select nullif(left(trim(c.client_name), 40), '') into app from auth.oauth_clients c
    where c.id = nullif(auth.jwt() ->> 'client_id', '')::uuid and c.deleted_at is null and c.registration_type::text = 'manual';
  return coalesce(app, 'AI assistant');
exception when undefined_table or undefined_column or insufficient_privilege or invalid_text_representation then
  return 'AI assistant';
end;
$$;
-- Only the two functions below use it.
revoke all on function public.ai_app_name() from public, anon, authenticated;

-- Which AI connection made the change (its x-writ-client id), so a connection can tell its own change from another app's.
-- Empty for a person's change.
alter table public.step_versions add column changed_by_client text;

-- As in 20261130000000_lock_every_step.sql, except for the label.
create or replace function public.acquire_lock(
  target_piece uuid, lock_scope text, target_section uuid, client text, kind text,
  take_over boolean default false, lease_seconds integer default 180
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  sid uuid := coalesce(target_section, '00000000-0000-0000-0000-000000000000');
  who text;
  label text;
  cur edit_locks;
  new_token uuid;
  lease interval := make_interval(secs => greatest(30, least(coalesce(lease_seconds, 180), 900)));
begin
  select * into p from pieces where id = target_piece;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  if lock_scope not in ('scope', 'research', 'outline', 'section', 'final') then
    raise exception 'a lock is on the scope, the research, the outline, a section or the final checks';
  end if;
  if lock_scope = 'section' and target_section is null then raise exception 'name the section'; end if;
  if lock_scope <> 'section' then sid := '00000000-0000-0000-0000-000000000000'; end if;
  if lock_scope = 'section' and not exists (select 1 from piece_sections where id = target_section and piece_id = target_piece) then
    raise exception 'section not found';
  end if;
  if kind not in ('person', 'ai') then raise exception 'a lock is held by a person or by an AI app'; end if;
  if coalesce(trim(client), '') = '' then raise exception 'say which client is asking'; end if;
  select coalesce(nullif(trim(display_name), ''), email) into who from profiles where id = auth.uid();
  label := case when kind = 'ai' then ai_app_name() || ' (for ' || coalesce(who, 'a writer') || ')' else coalesce(who, 'Someone') end;

  delete from edit_locks where expires_at < now() - interval '1 day';

  if take_over then
    select * into cur from edit_locks where piece_id = target_piece and scope = lock_scope and section_id = sid;
    if cur.piece_id is not null and cur.expires_at > now() and cur.holder_client <> client then
      insert into piece_events (company_id, piece_id, actor, action, detail)
        values (p.company_id, p.id, auth.uid(), 'lock_taken_over',
                jsonb_build_object('scope', lock_scope, 'section', target_section, 'from', cur.holder_label, 'to', label));
    end if;
    insert into edit_locks (piece_id, scope, section_id, holder_client, holder_user, holder_kind, holder_label, token, acquired_at, expires_at)
      values (target_piece, lock_scope, sid, client, auth.uid(), kind, label, gen_random_uuid(), now(), now() + lease)
      on conflict (piece_id, scope, section_id) do update set
        holder_client = excluded.holder_client, holder_user = excluded.holder_user, holder_kind = excluded.holder_kind,
        holder_label = excluded.holder_label, token = excluded.token, acquired_at = excluded.acquired_at, expires_at = excluded.expires_at
      returning token into new_token;
    return jsonb_build_object('ok', true, 'token', new_token, 'expires_at', now() + lease);
  end if;

  insert into edit_locks (piece_id, scope, section_id, holder_client, holder_user, holder_kind, holder_label, token, acquired_at, expires_at)
    values (target_piece, lock_scope, sid, client, auth.uid(), kind, label, gen_random_uuid(), now(), now() + lease)
    on conflict (piece_id, scope, section_id) do update set
      holder_client = excluded.holder_client, holder_user = excluded.holder_user, holder_kind = excluded.holder_kind,
      holder_label = excluded.holder_label, token = excluded.token, expires_at = excluded.expires_at,
      acquired_at = case when edit_locks.holder_client = excluded.holder_client and edit_locks.expires_at > now() then edit_locks.acquired_at else now() end
      where edit_locks.expires_at <= now() or edit_locks.holder_client = excluded.holder_client
    returning token into new_token;
  if new_token is not null then
    return jsonb_build_object('ok', true, 'token', new_token, 'expires_at', now() + lease);
  end if;
  select * into cur from edit_locks where piece_id = target_piece and scope = lock_scope and section_id = sid;
  return jsonb_build_object('ok', false, 'holder_label', cur.holder_label, 'holder_kind', cur.holder_kind,
                            'since', cur.acquired_at, 'expires_at', cur.expires_at);
end;
$$;

-- As in 20261201000000_call_locks_and_versions.sql, except for the label and the new column.
create or replace function public.bump_step_version(p_piece uuid, p_scope text, p_section uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  who text;
  label text;
  ai_client text := case when auth.uid() is not null and request_client() like 'ai-%' then request_client() end;
begin
  if not exists (select 1 from pieces where id = p_piece) then return; end if;
  if auth.uid() is not null then
    select coalesce(nullif(trim(display_name), ''), email) into who from profiles where id = auth.uid();
    label := case when coalesce(request_client(), '') like 'ai-%' then ai_app_name() || ' (for ' || coalesce(who, 'a writer') || ')'
                  else coalesce(who, 'Someone') end;
  else
    label := 'Writ AI';
  end if;
  insert into step_versions (piece_id, scope, section_id, version, changed_by, changed_by_label, changed_by_client)
    values (p_piece, p_scope, coalesce(p_section, '00000000-0000-0000-0000-000000000000'), clock_timestamp(), auth.uid(), label, ai_client)
    on conflict (piece_id, scope, section_id) do update set
      version = excluded.version, changed_by = excluded.changed_by, changed_by_label = excluded.changed_by_label,
      changed_by_client = excluded.changed_by_client;
end;
$$;
