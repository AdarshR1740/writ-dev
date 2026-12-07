-- Account deletion, part 2: request, cancel and erase.
-- Spec: docs/specs/account-deletion.md (criteria 5-18).
-- The functions are security definer because they write to the auth schema.

-- An erase run may remove the last editor or owner of a company (state can change in the
-- 30 days since the request). The two protection triggers step aside for it only.
create or replace function public.protect_last_editor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('writ.erasing', true) = 'on' and auth.uid() is null then return coalesce(new, old); end if;
  if old.role in ('editor', 'owner') and (tg_op = 'DELETE' or new.role not in ('editor', 'owner')) then
    if (select count(*) from memberships where company_id = old.company_id and role in ('editor', 'owner')) <= 1 then
      raise exception 'a company needs at least one editor';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.protect_owners() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('writ.erasing', true) = 'on' and auth.uid() is null then return coalesce(new, old); end if;
  -- An editor cannot remove or demote an owner.
  if tg_op in ('UPDATE', 'DELETE') and old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner')
     and auth.uid() is not null and not is_owner(old.company_id) then
    raise exception 'Only an owner can remove or change an owner.';
  end if;
  -- Removing or demoting the last owner.
  if tg_op in ('UPDATE', 'DELETE') and old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    if (select count(*) from memberships where company_id = old.company_id and role = 'owner') <= 1 then
      raise exception 'A company needs at least one owner.';
    end if;
  end if;
  -- Making an owner.
  if tg_op in ('INSERT', 'UPDATE') and new.role = 'owner'
     and (tg_op = 'INSERT' or old.role <> 'owner')
     and auth.uid() is not null and not is_owner(new.company_id)
     -- An owner's invitation (only an owner can create one) lets the invited person join as owner.
     and not exists (
       select 1 from invitations i join profiles pr on lower(pr.email) = lower(i.email)
       where i.company_id = new.company_id and i.role = 'owner' and pr.id = new.user_id
         and i.accepted_at is null and i.expires_at > now()
     ) then
    raise exception 'Only an owner can make an owner.';
  end if;
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------------
-- Request: lock the account now, erase in 30 days.
-- ---------------------------------------------------------------------------
create function public.request_account_deletion(target uuid) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  prof profiles;
  due timestamptz;
  companies uuid[];
begin
  if me is null then raise exception 'Only an owner can delete accounts.'; end if;
  -- An erased account has no memberships left, so say so before the owner check.
  select * into prof from profiles where id = target;
  if not found then raise exception 'Only an owner can delete accounts.'; end if;
  if prof.erased_at is not null then raise exception 'This account is already erased.'; end if;
  -- The requester must own at least one company the target belongs to.
  if not exists (
    select 1 from memberships t join memberships r on r.company_id = t.company_id
    where t.user_id = target and r.user_id = me and r.role = 'owner'
  ) then
    raise exception 'Only an owner can delete accounts.';
  end if;
  select * into prof from profiles where id = target for update;
  -- A second request changes nothing.
  if prof.erase_after is not null then return prof.erase_after; end if;

  -- The requester must own every company the target belongs to.
  if exists (
    select 1 from memberships t
    where t.user_id = target
      and not exists (select 1 from memberships r where r.company_id = t.company_id and r.user_id = me and r.role = 'owner')
  ) then
    raise exception 'This person also belongs to another company. Ask that company''s owner.';
  end if;

  -- The last owner of a company cannot be deleted.
  if exists (
    select 1 from memberships t
    where t.user_id = target and t.role = 'owner'
      and (select count(*) from memberships o where o.company_id = t.company_id and o.role = 'owner') <= 1
  ) then
    raise exception 'This person is the last owner of a company. Make another owner first.';
  end if;

  due := now() + interval '30 days';
  select coalesce(array_agg(company_id), '{}') into companies from memberships where user_id = target;

  update profiles set deletion_requested_at = now(), erase_after = due where id = target;
  -- Block sign-in and end open sessions. (A very late date is used because GoTrue reads a timestamp.)
  update auth.users set banned_until = now() + interval '100 years' where id = target;
  delete from auth.refresh_tokens where user_id = target::text;
  delete from auth.sessions where user_id = target;
  -- Release any edit lock the person holds.
  delete from edit_locks where holder_user = target;

  insert into account_deletion_audit (action, requester, target, company_ids) values ('requested', me, target, companies);
  return due;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cancel: within the 30 days.
-- ---------------------------------------------------------------------------
create function public.cancel_account_deletion(target uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  prof profiles;
  companies uuid[];
begin
  if me is null then raise exception 'Only an owner can delete accounts.'; end if;
  select * into prof from profiles where id = target;
  if not found then raise exception 'Only an owner can delete accounts.'; end if;
  if prof.erased_at is not null then raise exception 'This account is already erased.'; end if;
  if not exists (
    select 1 from memberships t join memberships r on r.company_id = t.company_id
    where t.user_id = target and r.user_id = me and r.role = 'owner'
  ) then
    raise exception 'Only an owner can delete accounts.';
  end if;
  select * into prof from profiles where id = target for update;
  if prof.erase_after is null then return; end if;

  select coalesce(array_agg(company_id), '{}') into companies from memberships where user_id = target;
  update profiles set deletion_requested_at = null, erase_after = null where id = target;
  update auth.users set banned_until = null where id = target;
  insert into account_deletion_audit (action, requester, target, company_ids) values ('cancelled', me, target, companies);
end;
$$;

-- ---------------------------------------------------------------------------
-- Erase: run daily by the service role. Returns how many accounts were erased.
-- Each account is its own sub-transaction: a failure rolls back that account only and
-- the next run retries it. The warning holds the id, never a name or an email.
-- ---------------------------------------------------------------------------
create function public.erase_due_accounts() returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  p record;
  done integer := 0;
begin
  perform set_config('writ.erasing', 'on', true);
  for p in
    select id, email, display_name from profiles
    where erase_after <= now() and erased_at is null and deletion_requested_at is not null
    order by erase_after
  loop
    begin
      perform public.erase_one_account(p.id);
      done := done + 1;
    exception when others then
      raise warning 'erase failed for profile % (sqlstate %)', p.id, sqlstate;
    end;
  end loop;
  perform set_config('writ.erasing', 'off', true);
  return done;
end;
$$;

create function public.erase_one_account(target uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  prof profiles;
  old_name text;
  old_email text;
  label text;
  placeholder text;
  companies uuid[];
  k text;
begin
  select * into prof from profiles where id = target for update;
  if not found or prof.erased_at is not null then return; end if;

  old_email := prof.email;
  old_name := coalesce(nullif(trim(prof.display_name), ''), prof.email);
  label := 'Deleted user ' || nextval('public.deleted_user_seq');
  placeholder := 'deleted-' || target || '@deleted.invalid';
  select coalesce(array_agg(company_id), '{}') into companies from memberships where user_id = target;

  -- The triggers that protect the last editor or owner step aside for this call (and only when no
  -- user is signed in, so a signed-in person setting this value gains nothing).
  perform set_config('writ.erasing', 'on', true);

  update profiles set email = placeholder, display_name = label, erased_at = now() where id = target;

  update auth.users set
    email = placeholder,
    raw_user_meta_data = '{}'::jsonb,
    raw_app_meta_data = '{}'::jsonb,
    encrypted_password = '',
    phone = null,
    last_sign_in_at = null,
    email_change = '',
    email_change_token_new = '',
    email_change_token_current = '',
    confirmation_token = '',
    recovery_token = '',
    banned_until = now() + interval '100 years'
  where id = target;
  delete from auth.identities where user_id = target;
  delete from auth.refresh_tokens where user_id = target::text;
  delete from auth.sessions where user_id = target;
  -- Sign-in log entries name the person (email, IP). Remove them where the tables exist.
  if to_regclass('auth.audit_log_entries') is not null then
    execute 'delete from auth.audit_log_entries where payload ->> ''actor_id'' = $1' using target::text;
  end if;
  if to_regclass('auth.flow_state') is not null then execute 'delete from auth.flow_state where user_id = $1' using target; end if;
  if to_regclass('auth.mfa_factors') is not null then execute 'delete from auth.mfa_factors where user_id = $1' using target; end if;
  if to_regclass('auth.one_time_tokens') is not null then execute 'delete from auth.one_time_tokens where user_id = $1' using target; end if;

  delete from memberships where user_id = target;
  delete from ask_messages where user_id = target;
  delete from invitations where lower(email) = lower(old_email);
  update usage_events set user_id = null where user_id = target;
  delete from edit_locks where holder_user = target;

  -- Names the person left in piece history (for example a lock taken over from them).
  foreach k in array array['from', 'to', 'label', 'name', 'holder_label'] loop
    update piece_events set detail = jsonb_set(detail, array[k], to_jsonb(label))
    where detail is not null and jsonb_typeof(detail) = 'object' and detail ->> k in (old_name, old_email);
  end loop;

  insert into account_deletion_audit (action, requester, target, company_ids) values ('erased', null, target, companies);
end;
$$;

-- Who can call what.
revoke all on function public.request_account_deletion(uuid) from public, anon;
revoke all on function public.cancel_account_deletion(uuid) from public, anon;
grant execute on function public.request_account_deletion(uuid) to authenticated;
grant execute on function public.cancel_account_deletion(uuid) to authenticated;
revoke all on function public.erase_due_accounts() from public, anon, authenticated;
revoke all on function public.erase_one_account(uuid) from public, anon, authenticated;
grant execute on function public.erase_due_accounts() to service_role;
