-- Client accounts, part 4: account deletion moves to the client owner.
-- Spec: docs/specs/client-accounts.md (criteria 28-32). Behaviour after the checks is as in
-- docs/specs/account-deletion.md: 30 days, sign-in ban, audit row, scrub.

alter table public.account_deletion_audit add column client_id uuid;
create index account_deletion_audit_client_idx on public.account_deletion_audit (client_id);
-- Rows made before this migration belong to the one client that existed then.
update public.account_deletion_audit a set client_id = (
  select c.client_id from companies c where c.id = any (a.company_ids) limit 1
) where client_id is null and cardinality(company_ids) > 0;
-- Older rows with no company: use the person who made the request or was the target, if they still have a client.
update public.account_deletion_audit a set client_id = (
  select p.client_id from profiles p where p.id in (a.requester, a.target) and p.client_id is not null limit 1
) where client_id is null;

-- Is the signed-in person the owner of their client?
create function public.is_client_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and client_role = 'owner' and erased_at is null);
$$;
revoke all on function public.is_client_owner() from public, anon;
grant execute on function public.is_client_owner() to authenticated;

-- The client owner reads the rows of their client. Nobody writes through the API.
drop policy account_deletion_audit_select on public.account_deletion_audit;
create policy account_deletion_audit_select on public.account_deletion_audit for select to authenticated
  using (client_id is not null and client_id = public.my_client_id() and public.is_client_owner());

create or replace function public.protect_deletion_columns() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.deletion_requested_at is distinct from old.deletion_requested_at
    or new.erase_after is distinct from old.erase_after
    or new.erased_at is distinct from old.erased_at) then
    raise exception 'Only a client owner can delete accounts.';
  end if;
  return new;
end;
$$;

drop function public.request_account_deletion(uuid);
create function public.request_account_deletion(target uuid) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  my_client uuid;
  prof profiles;
  due timestamptz;
  companies uuid[];
begin
  if me is null or not is_client_owner() then raise exception 'Only a client owner can delete accounts.'; end if;
  my_client := my_client_id();
  -- The client check runs first. A person outside the client, or an unknown id, gives the same answer.
  select * into prof from profiles where id = target and client_id = my_client;
  if not found then raise exception 'Person not found.'; end if;
  if prof.erased_at is not null then raise exception 'This account is already erased.'; end if;
  if prof.client_role = 'owner' then
    raise exception 'The client owner cannot be deleted. Ask Writ to close the client.';
  end if;
  select * into prof from profiles where id = target for update;
  -- A second request changes nothing.
  if prof.erase_after is not null then return prof.erase_after; end if;

  due := now() + interval '30 days';
  select coalesce(array_agg(company_id), '{}') into companies from memberships where user_id = target;

  update profiles set deletion_requested_at = now(), erase_after = due where id = target;
  -- Block sign-in and end open sessions. (A very late date is used because GoTrue reads a timestamp.)
  update auth.users set banned_until = now() + interval '100 years' where id = target;
  delete from auth.refresh_tokens where user_id = target::text;
  delete from auth.sessions where user_id = target;
  -- Release any edit lock the person holds.
  delete from edit_locks where holder_user = target;

  insert into account_deletion_audit (action, requester, target, company_ids, client_id)
    values ('requested', me, target, companies, my_client);
  return due;
end;
$$;

drop function public.cancel_account_deletion(uuid);
create function public.cancel_account_deletion(target uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  my_client uuid;
  prof profiles;
  companies uuid[];
begin
  if me is null or not is_client_owner() then raise exception 'Only a client owner can delete accounts.'; end if;
  my_client := my_client_id();
  select * into prof from profiles where id = target and client_id = my_client;
  if not found then raise exception 'Person not found.'; end if;
  if prof.erased_at is not null then raise exception 'This account is already erased.'; end if;
  select * into prof from profiles where id = target for update;
  if prof.erase_after is null then return; end if;

  select coalesce(array_agg(company_id), '{}') into companies from memberships where user_id = target;
  update profiles set deletion_requested_at = null, erase_after = null where id = target;
  update auth.users set banned_until = null where id = target;
  insert into account_deletion_audit (action, requester, target, company_ids, client_id)
    values ('cancelled', me, target, companies, my_client);
end;
$$;

-- The erase keeps the client on its audit row. (The erase cleanup trigger clears the person's client,
-- so the value is read before the update.)
create or replace function public.erase_one_account(target uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  prof profiles;
  old_name text;
  old_email text;
  label text;
  placeholder text;
  companies uuid[];
  client uuid;
  k text;
begin
  select * into prof from profiles where id = target for update;
  if not found or prof.erased_at is not null then return; end if;

  client := prof.client_id;  -- read before the erase cleanup clears it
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

  insert into account_deletion_audit (action, requester, target, company_ids, client_id) values ('erased', null, target, companies, client);
end;
$$;

revoke all on function public.request_account_deletion(uuid) from public, anon;
revoke all on function public.cancel_account_deletion(uuid) from public, anon;
grant execute on function public.request_account_deletion(uuid) to authenticated;
grant execute on function public.cancel_account_deletion(uuid) to authenticated;
revoke all on function public.erase_one_account(uuid) from public, anon, authenticated;
