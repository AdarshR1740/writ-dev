-- Owner role (docs/specs/account-deletion.md, criteria 1-4).
-- An owner can do everything an editor can, plus delete accounts (later migrations).
-- Every editor check in the database goes through is_editor(), so changing it is enough.

alter table public.memberships drop constraint memberships_role_check;
alter table public.memberships add constraint memberships_role_check
  check (role in ('owner', 'editor', 'member'));
alter table public.invitations drop constraint invitations_role_check;
alter table public.invitations add constraint invitations_role_check
  check (role in ('owner', 'editor', 'member'));

-- Editors and owners both pass every editor check.
create or replace function public.is_editor(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships
    where company_id = target and user_id = auth.uid() and role in ('editor', 'owner')
  );
$$;

create function public.is_owner(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships where company_id = target and user_id = auth.uid() and role = 'owner'
  );
$$;

-- The last editor-or-owner cannot be removed or demoted to member.
create or replace function public.protect_last_editor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role in ('editor', 'owner') and (tg_op = 'DELETE' or new.role not in ('editor', 'owner')) then
    if (select count(*) from memberships where company_id = old.company_id and role in ('editor', 'owner')) <= 1 then
      raise exception 'a company needs at least one editor';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

-- The last owner cannot be removed or demoted, once a company has an owner.
-- Only an owner can create, remove or demote an owner. The checks apply to signed-in
-- users (RLS path). The first owner of a company is set by hand in the SQL editor, where
-- there is no signed-in user (docs/reference/runbook.md).
create function public.protect_owners() returns trigger
language plpgsql security definer set search_path = public as $$
begin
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
create trigger memberships_protect_owners before insert or update or delete on public.memberships
  for each row execute function public.protect_owners();

-- Invitations: only an owner can invite an owner.
create function public.protect_owner_invites() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'owner' and auth.uid() is not null and not is_owner(new.company_id) then
    raise exception 'Only an owner can invite an owner.';
  end if;
  return new;
end;
$$;
create trigger invitations_protect_owner_invites before insert or update on public.invitations
  for each row execute function public.protect_owner_invites();
