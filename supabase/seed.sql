-- Development data for a LOCAL database only. It runs when `supabase start` makes a new database and on `supabase db reset`
-- (see scripts/reset-dev-data.sh). Never run it on a hosted project: it makes a user with a published password.
--
--   Sign in at http://localhost:5173 with  dev@writ.test  /  dev-password-1
--
-- It makes one editor, one company with its four setup documents, and one piece at the Scope step.

do $$
declare
  dev_user constant uuid := 'd0000000-0000-4000-8000-0000000000d1';
  dev_company constant uuid := 'dc000000-0000-4000-8000-0000000000c1';
  dev_client constant uuid := 'dc000000-0000-4000-8000-0000000000c0';
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000', dev_user, 'authenticated', 'authenticated', 'dev@writ.test',
    crypt('dev-password-1', gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"display_name":"Dev Editor"}', now(), now(),
    '', '', '', ''
  ) on conflict (id) do nothing;

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), dev_user, dev_user::text, jsonb_build_object('sub', dev_user::text, 'email', 'dev@writ.test'), 'email', now(), now(), now())
  on conflict do nothing;

  -- The sign-up trigger has made the profile. The company is made the way create_company makes one.
  -- The dev person is the owner of one client, which holds the company (docs/specs/client-accounts.md).
  insert into public.clients (id, name) values (dev_client, 'Dev Client') on conflict (id) do nothing;
  update public.profiles set client_id = dev_client, client_role = 'owner' where id = dev_user and client_id is null;
  insert into public.companies (id, name, created_by, client_id) values (dev_company, 'Dev Company', dev_user, dev_client) on conflict (id) do nothing;
  insert into public.memberships (company_id, user_id, role) values (dev_company, dev_user, 'owner') on conflict (company_id, user_id) do nothing;
  insert into public.context_documents (company_id, kind)
    select dev_company, k from unnest(array['icp', 'positioning', 'strategy_notes', 'core_voice']) as k
    where not exists (select 1 from public.context_documents where company_id = dev_company);

  -- One piece, started as the app starts one (create_piece reads who is calling from the sign-in claims).
  if not exists (select 1 from public.pieces where company_id = dev_company) then
    perform set_config('request.jwt.claims', json_build_object('sub', dev_user, 'role', 'authenticated')::text, true);
    perform public.create_piece(dev_company, 'Why weekly demand planning works', 'weekly demand planning', 'demand planning', null::uuid, ''::text, ''::text, ''::text);
  end if;
end;
$$;
