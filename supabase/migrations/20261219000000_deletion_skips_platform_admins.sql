-- A client owner cannot request deletion of a platform admin who is a member of their client.
-- (The delete would ban the admin's sign-in and, after 30 days, erase their admin rights.)
-- Only the request function changes; behaviour is otherwise as in 20261218000000.

create or replace function public.request_account_deletion(target uuid) returns timestamptz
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
  -- A Writ platform admin who is a plain member of the client is not the client owner's to remove.
  if exists (select 1 from platform_admins where user_id = target) then
    raise exception 'A Writ admin cannot be deleted here. Ask Writ.';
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
