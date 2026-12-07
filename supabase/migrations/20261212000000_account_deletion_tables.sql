-- Account deletion, part 1: columns, number sequence, audit table.
-- Spec: docs/specs/account-deletion.md. Functions come in the next migration.

alter table public.profiles
  add column deletion_requested_at timestamptz,
  add column erase_after timestamptz,
  add column erased_at timestamptz;

-- Each erased person gets a number ("Deleted user 7"). Never reused. Gaps are fine.
create sequence public.deleted_user_seq;

-- Proof that a request, cancel or erase happened and by whom. No email, no name.
create table public.account_deletion_audit (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('requested', 'cancelled', 'erased')),
  requester uuid,                          -- null for the scheduled erase run
  target uuid not null,
  company_ids uuid[] not null default '{}', -- the target's companies at that time
  created_at timestamptz not null default now()
);
create index account_deletion_audit_target_idx on public.account_deletion_audit (target);

alter table public.account_deletion_audit enable row level security;
-- An owner reads a row only when they own every company in it (so no other company's id is shown).
-- Nobody writes through the API: only the security definer functions in the next migration insert rows.
create policy account_deletion_audit_select on public.account_deletion_audit for select to authenticated
  using (cardinality(company_ids) > 0 and not exists (select 1 from unnest(company_ids) c where not is_owner(c)));

-- People update their own profile row (profiles_update), so block the deletion columns.
create function public.protect_deletion_columns() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.deletion_requested_at is distinct from old.deletion_requested_at
    or new.erase_after is distinct from old.erase_after
    or new.erased_at is distinct from old.erased_at) then
    raise exception 'Only an owner can delete accounts.';
  end if;
  return new;
end;
$$;
create trigger profiles_protect_deletion_columns before update on public.profiles
  for each row execute function public.protect_deletion_columns();
