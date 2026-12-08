-- Client accounts: what an erase does to the new data (docs/specs/client-accounts.md criterion 17).
-- When a profile is marked erased: the person stops being a platform admin, leaves the client, and
-- their address is replaced in client invitations. A trigger does this so the erase function
-- (account deletion migration) does not need a second rewrite here; step 4 of the spec reworks it.
create function public.erase_client_cleanup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.erased_at is not null and old.erased_at is null then
    delete from platform_admins where user_id = new.id;
    update client_invitations set email = 'erased' where lower(email) = lower(old.email);
    if new.client_id is not null then
      update profiles set client_id = null, client_role = null where id = new.id;
    end if;
  end if;
  return null;
end;
$$;
create trigger profiles_erase_cleanup after update of erased_at on public.profiles
  for each row execute function public.erase_client_cleanup();
