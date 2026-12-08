-- Client accounts, part 1: tables, backfill, triggers.
-- Spec: docs/specs/client-accounts.md (criteria 1-4, 13, 14, 34-36).
-- A client is one customer of Writ. It owns companies. A person is in at most one client.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
alter table public.clients enable row level security;

-- One client per person: the client is a column on the profile.
alter table public.profiles
  add column client_id uuid references public.clients (id),
  add column client_role text check (client_role in ('owner', 'member')),
  add constraint profiles_client_pair check ((client_id is null) = (client_role is null));
create index profiles_client_idx on public.profiles (client_id);
-- One client owner per client.
create unique index profiles_one_client_owner on public.profiles (client_id) where client_role = 'owner';

alter table public.companies add column client_id uuid references public.clients (id);
create index companies_client_idx on public.companies (client_id);

-- Onboarding by link. Nobody reads this through the API (no policy): only security definer functions do.
create table public.client_invitations (
  id uuid primary key default gen_random_uuid(),
  client_name text not null check (char_length(client_name) between 1 and 120),
  email text not null,
  token uuid not null unique default gen_random_uuid(),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  client_id uuid references public.clients (id)
);
alter table public.client_invitations enable row level security;

-- ---------------------------------------------------------------------------
-- Backfill (criteria 34-36): all existing companies go into one client.
-- The owner is who created the oldest company; if that person is gone or erased, the earliest
-- editor or owner of it. With no companies, nothing is made. A second run does nothing.
-- ---------------------------------------------------------------------------
create function public.backfill_client_accounts() returns void
language plpgsql security definer set search_path = public as $$
declare
  oldest companies;
  owner_id uuid;
  new_client uuid;
begin
  if not exists (select 1 from companies where client_id is null) then return; end if;

  select * into oldest from companies where client_id is null order by created_at, id limit 1;

  select p.id into owner_id from profiles p where p.id = oldest.created_by and p.erased_at is null;
  if owner_id is null then
    select m.user_id into owner_id
    from memberships m join profiles p on p.id = m.user_id
    where m.company_id = oldest.id and m.role in ('editor', 'owner') and p.erased_at is null
    order by m.created_at, m.user_id limit 1;
  end if;
  if owner_id is null then
    raise exception 'Cannot pick a client owner: the oldest company (%) has no usable creator, editor or owner.', oldest.id;
  end if;

  insert into clients (name, created_by) values (oldest.name, null) returning id into new_client;
  update companies set client_id = new_client where client_id is null;

  -- Everyone who is not erased joins the client; the owner gets the owner role.
  update profiles set client_id = new_client, client_role = 'member'
    where client_id is null and erased_at is null;
  update profiles set client_role = 'owner' where id = owner_id;

  -- The client owner is an owner of every company in the client.
  insert into memberships (company_id, user_id, role)
    select c.id, owner_id, 'owner' from companies c where c.client_id = new_client
  on conflict (company_id, user_id) do update set role = 'owner';
end;
$$;
-- Not for the API: only the migration (and the tests) call it.
revoke all on function public.backfill_client_accounts() from public, anon, authenticated;
select public.backfill_client_accounts();

alter table public.companies alter column client_id set not null;

-- ---------------------------------------------------------------------------
-- Who is in which client
-- ---------------------------------------------------------------------------
create function public.my_client_id() returns uuid
language sql stable security definer set search_path = public as $$
  select client_id from profiles where id = auth.uid();
$$;

revoke all on function public.my_client_id() from public, anon;
grant execute on function public.my_client_id() to authenticated;

-- A person reads only their own client's row. Nobody writes through the API.
create policy clients_select on public.clients for select to authenticated
  using (id = public.my_client_id());

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
-- The client columns on a profile change only through security definer functions (and by hand in
-- SQL). The client owner cannot be removed or demoted by a signed-in person.
create function public.protect_client_columns() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.client_id is not distinct from old.client_id and new.client_role is not distinct from old.client_role then
    return new;
  end if;
  -- A signed-in person cannot do it. The erase job and SQL by hand have no signed-in person.
  if old.client_role = 'owner' and auth.uid() is not null then
    raise exception 'The client owner cannot be removed.';
  end if;
  if current_user in ('authenticated', 'anon') then
    raise exception 'Client settings cannot be changed here.';
  end if;
  return new;
end;
$$;
create trigger profiles_protect_client_columns before update on public.profiles
  for each row execute function public.protect_client_columns();

-- A company cannot move to another client through the API (companies_update lets an editor change
-- other columns of it). Moving a company is done by hand in SQL.
create function public.protect_company_client() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.client_id is distinct from old.client_id and auth.uid() is not null then
    raise exception 'A company cannot move to another client.';
  end if;
  return new;
end;
$$;
create trigger companies_protect_client before update on public.companies
  for each row execute function public.protect_company_client();

-- A new company gets the client owner as an owner, whoever created it.
create function public.add_client_owner_to_company() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  owner_id uuid;
begin
  select id into owner_id from profiles where client_id = new.client_id and client_role = 'owner';
  if owner_id is not null then
    insert into memberships (company_id, user_id, role) values (new.id, owner_id, 'owner')
    on conflict (company_id, user_id) do update set role = 'owner';
  end if;
  return new;
end;
$$;
create trigger companies_add_client_owner after insert on public.companies
  for each row execute function public.add_client_owner_to_company();

-- The client owner stays an owner of every company in the client (criterion 14).
create function public.protect_client_owner_membership() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Only a signed-in person is stopped. The erase job and SQL by hand have no signed-in person.
  if auth.uid() is null then return coalesce(new, old); end if;
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner' or new.user_id <> old.user_id)
     and exists (
       select 1 from companies c join profiles p on p.client_id = c.client_id and p.client_role = 'owner'
       where c.id = old.company_id and p.id = old.user_id
     ) then
    raise exception 'The client owner cannot be removed.';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger memberships_protect_client_owner before update or delete on public.memberships
  for each row execute function public.protect_client_owner_membership();

-- protect_owners (from the account deletion migration) refuses "Only an owner can make an owner."
-- to a signed-in person. The client owner's own row, added when someone else makes a company, is
-- not that case: replace it with one more exception.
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
     ) then
    raise exception 'Only an owner can make an owner.';
  end if;
  return coalesce(new, old);
end;
$$;

-- create_company: the company takes the client of the person who makes it. Step 2 of the spec adds
-- the permission check and the exact messages. A person with no client cannot make a company.
create or replace function public.create_company(company_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
  my_client uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into profiles (id, email, display_name)
    select u.id, u.email, coalesce(u.raw_user_meta_data ->> 'display_name', split_part(u.email, '@', 1))
    from auth.users u where u.id = auth.uid()
    on conflict (id) do nothing;
  select client_id into my_client from profiles where id = auth.uid();
  if my_client is null then
    raise exception 'You need an invitation to use Writ. Ask your team''s owner or Writ for a link.';
  end if;
  insert into companies (name, created_by, client_id) values (trim(company_name), auth.uid(), my_client) returning id into new_id;
  -- If the creator is the client owner, the trigger has already made them an owner.
  insert into memberships (company_id, user_id, role) values (new_id, auth.uid(), 'editor')
    on conflict (company_id, user_id) do nothing;
  insert into context_documents (company_id, kind)
    select new_id, k from unnest(array['icp', 'positioning', 'strategy_notes', 'core_voice', 'visual_style']) as k;
  return new_id;
end;
$$;
