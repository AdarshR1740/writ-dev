-- Client accounts, part 2: client invites, who may make a company, one client per person.
-- Spec: docs/specs/client-accounts.md (criteria 5-12, 16-19).

-- ---------------------------------------------------------------------------
-- Platform admins. Set by SQL only. Nobody reads or writes this table through the API.
-- ---------------------------------------------------------------------------
create table public.platform_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;
revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- Client invite: a platform admin makes it, the invited person accepts it.
-- ---------------------------------------------------------------------------
create function public.create_client_invitation(client_name text, invite_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_token uuid;
begin
  if auth.uid() is null or not is_platform_admin() then
    raise exception 'Only a platform admin can invite a client.';
  end if;
  if char_length(trim(coalesce(client_name, ''))) not between 1 and 120 then
    raise exception 'Enter a client name of 1 to 120 characters.';
  end if;
  if position('@' in coalesce(invite_email, '')) < 2 then
    raise exception 'Enter a valid email address.';
  end if;
  insert into client_invitations (client_name, email, created_by)
    values (trim(client_name), lower(trim(invite_email)), auth.uid())
    returning token into new_token;
  return new_token;
end;
$$;
revoke all on function public.create_client_invitation(text, text) from public, anon;
grant execute on function public.create_client_invitation(text, text) to authenticated;

-- Accepting makes the client and the person its client owner, in one transaction.
create function public.accept_client_invitation(invite_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inv client_invitations;
  me profiles;
  auth_email text;
  confirmed timestamptz;
  new_client uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into me from profiles where id = auth.uid();
  -- The real sign-in address is in auth.users. The profile copy is not trusted.
  select email, email_confirmed_at into auth_email, confirmed from auth.users where id = auth.uid();
  select * into inv from client_invitations where token = invite_token for update;
  if inv.id is null then raise exception 'This invitation was not found.'; end if;
  if inv.accepted_at is not null then raise exception 'This invitation was already used.'; end if;
  if inv.expires_at < now() then raise exception 'This invitation has expired.'; end if;
  if me.id is null or lower(inv.email) <> lower(coalesce(auth_email, '')) then
    raise exception 'This invitation is for a different email.';
  end if;
  if confirmed is null then
    raise exception 'Confirm your email first, then open the link again.';
  end if;
  if me.client_id is not null then
    raise exception 'This email already belongs to a client. Sign in with a different email.';
  end if;

  insert into clients (name, created_by) values (inv.client_name, inv.created_by) returning id into new_client;
  update profiles set client_id = new_client, client_role = 'owner' where id = me.id;
  update client_invitations set accepted_at = now(), client_id = new_client where id = inv.id;
  return new_client;
end;
$$;
revoke all on function public.accept_client_invitation(uuid) from public, anon;
grant execute on function public.accept_client_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The email on a profile is a copy of the sign-in address. People cannot edit it through the API
-- (profiles_update lets them edit their own row), or they could claim an invited address.
-- ---------------------------------------------------------------------------
create function public.protect_profile_email() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.email is distinct from old.email and current_user in ('authenticated', 'anon') then
    raise exception 'Your email cannot be changed here.';
  end if;
  return new;
end;
$$;
create trigger profiles_protect_email before update on public.profiles
  for each row execute function public.protect_profile_email();

-- ---------------------------------------------------------------------------
-- One client per person, also for company invites (criteria 9 and 18).
-- A person with no client joins the client of the company they are invited to.
-- A person in another client is refused.
-- ---------------------------------------------------------------------------
create or replace function public.accept_invitation(invite_token uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  inv invitations;
  me text;
  confirmed timestamptz;
  my_client uuid;
  company_client uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  -- The real sign-in address is in auth.users. The profile copy is not trusted.
  select email, email_confirmed_at into me, confirmed from auth.users where id = auth.uid();
  select client_id into my_client from profiles where id = auth.uid();
  select * into inv from invitations where token = invite_token;
  if inv.id is null then raise exception 'invitation not found'; end if;
  if inv.accepted_at is not null then raise exception 'invitation already used'; end if;
  if inv.expires_at < now() then raise exception 'invitation expired'; end if;
  if lower(inv.email) <> lower(coalesce(me, '')) then raise exception 'invitation is for a different email'; end if;
  if confirmed is null then
    raise exception 'Confirm your email first, then open the link again.';
  end if;

  select client_id into company_client from companies where id = inv.company_id;
  if my_client is not null and my_client <> company_client then
    raise exception 'This email already belongs to a client. Sign in with a different email.';
  end if;
  if my_client is null then
    update profiles set client_id = company_client, client_role = 'member' where id = auth.uid();
  end if;

  insert into memberships (company_id, user_id, role) values (inv.company_id, auth.uid(), inv.role)
    on conflict (company_id, user_id) do nothing;
  update invitations set accepted_at = now() where id = inv.id;
  return inv.company_id;
end;
$$;

-- A membership never joins a person to a company of another client (defence in depth).
create function public.check_membership_client() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  person_client uuid;
  company_client uuid;
begin
  select client_id into person_client from profiles where id = new.user_id;
  select client_id into company_client from companies where id = new.company_id;
  if person_client is not null and person_client <> company_client then
    raise exception 'This email already belongs to a client. Sign in with a different email.';
  end if;
  return new;
end;
$$;
create trigger memberships_check_client before insert on public.memberships
  for each row execute function public.check_membership_client();

-- ---------------------------------------------------------------------------
-- Who may make a company (criteria 11 and 12).
-- The client owner, and anyone who is an owner or editor in a company of the client.
-- The creator becomes the owner. The trigger from part 1 adds the client owner too.
-- ---------------------------------------------------------------------------
-- protect_owners refuses "Only an owner can make an owner." to a signed-in person. A creator's own
-- row in a company they just made is not that case. (Nobody can insert memberships through the API:
-- only security definer functions do.)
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
     )
     -- The client owner is an owner of every company of the client.
     and not exists (
       select 1 from companies c join profiles p on p.client_id = c.client_id and p.client_role = 'owner'
       where c.id = new.company_id and p.id = new.user_id
     )
     -- The person who made the company is its first owner.
     and not (tg_op = 'INSERT' and exists (
       select 1 from companies c where c.id = new.company_id and c.created_by = new.user_id
     )) then
    raise exception 'Only an owner can make an owner.';
  end if;
  return coalesce(new, old);
end;
$$;

create or replace function public.create_company(company_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
  me profiles;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into profiles (id, email, display_name)
    select u.id, u.email, coalesce(u.raw_user_meta_data ->> 'display_name', split_part(u.email, '@', 1))
    from auth.users u where u.id = auth.uid()
    on conflict (id) do nothing;
  select * into me from profiles where id = auth.uid();
  if me.client_id is null then
    raise exception 'You need an invitation to use Writ. Ask your team''s owner or Writ for a link.';
  end if;
  if me.client_role is distinct from 'owner' and not exists (
       select 1 from memberships m join companies c on c.id = m.company_id
       where m.user_id = auth.uid() and c.client_id = me.client_id and m.role in ('owner', 'editor')
     ) then
    raise exception 'Only an owner or editor can add companies.';
  end if;
  insert into companies (name, created_by, client_id) values (trim(company_name), auth.uid(), me.client_id)
    returning id into new_id;
  -- If the creator is the client owner, the trigger has already made them an owner.
  insert into memberships (company_id, user_id, role) values (new_id, auth.uid(), 'owner')
    on conflict (company_id, user_id) do nothing;
  insert into context_documents (company_id, kind)
    select new_id, k from unnest(array['icp', 'positioning', 'strategy_notes', 'core_voice', 'visual_style']) as k;
  return new_id;
end;
$$;
