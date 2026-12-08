-- Client accounts, part 3: platform admin reads, each one logged.
-- Spec: docs/specs/client-accounts.md (criteria 20-26).
-- An admin reads only through these functions. Each call writes one log row first, in the same
-- transaction. If the log row fails, the call fails and returns nothing. No function here writes
-- company data. Admin has no extra RLS rights, so the normal app shows an admin nothing extra.

-- ---------------------------------------------------------------------------
-- Log. Append only. No foreign keys on purpose: the log must outlive a client, company or person.
-- ---------------------------------------------------------------------------
create table public.admin_access_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null,
  client_id uuid,
  company_id uuid,
  action text not null check (action in ('list_clients', 'read_company', 'list_log')),
  created_at timestamptz not null default now()
);
create index admin_access_log_client_idx on public.admin_access_log (client_id, created_at desc);
alter table public.admin_access_log enable row level security;
-- No policy: the API cannot read or write the table. Only the functions below do.
revoke all on public.admin_access_log from public, anon, authenticated;

-- Nobody edits or deletes a log row, not even a database role that can reach the table.
create function public.admin_access_log_append_only() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'The admin access log cannot be changed.';
end;
$$;
create trigger admin_access_log_no_change before update or delete on public.admin_access_log
  for each row execute function public.admin_access_log_append_only();
create trigger admin_access_log_no_truncate before truncate on public.admin_access_log
  for each statement execute function public.admin_access_log_append_only();

-- ---------------------------------------------------------------------------
-- List clients: name, client owner email, company count, person count.
-- Also the ids and the company names, so the admin screen can open a company.
-- ---------------------------------------------------------------------------
create function public.admin_list_clients() returns table (
  client_id uuid,
  client_name text,
  owner_email text,
  company_count bigint,
  person_count bigint,
  companies jsonb
)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_platform_admin() then
    raise exception 'Not allowed.';
  end if;
  insert into admin_access_log (admin_id, action) values (auth.uid(), 'list_clients');
  return query
    select c.id, c.name,
      (select p.email from profiles p where p.client_id = c.id and p.client_role = 'owner'),
      (select count(*) from companies co where co.client_id = c.id),
      (select count(*) from profiles p where p.client_id = c.id),
      coalesce((select jsonb_agg(jsonb_build_object('id', co.id, 'name', co.name) order by co.name)
                from companies co where co.client_id = c.id), '[]'::jsonb)
    from clients c
    order by c.name, c.id;
end;
$$;
revoke all on function public.admin_list_clients() from public, anon;
grant execute on function public.admin_list_clients() to authenticated;

-- ---------------------------------------------------------------------------
-- Read one company: name, team, pieces with section text (50 a page), context documents,
-- usage per month. Never provider key secrets, never Ask Writ chats.
-- ---------------------------------------------------------------------------
create function public.admin_read_company(target_company uuid, page integer default 1) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  co companies;
  page_no integer := least(greatest(coalesce(page, 1), 1), 100000);
  page_size constant integer := 50;
  result jsonb;
begin
  if auth.uid() is null or not is_platform_admin() then
    raise exception 'Not allowed.';
  end if;
  select * into co from companies where id = target_company;
  if not found then
    raise exception 'Company not found.';
  end if;
  insert into admin_access_log (admin_id, client_id, company_id, action)
    values (auth.uid(), co.client_id, co.id, 'read_company');

  select jsonb_build_object(
    'company', jsonb_build_object('id', co.id, 'name', co.name),
    'team', coalesce((
      select jsonb_agg(jsonb_build_object(
        'display_name', p.display_name, 'email', p.email, 'role', m.role) order by p.email)
      from memberships m join profiles p on p.id = m.user_id
      where m.company_id = co.id), '[]'::jsonb),
    'page', page_no,
    'page_size', page_size,
    'pieces_total', (select count(*) from pieces where company_id = co.id),
    'pieces', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pg.id, 'title', pg.title, 'status', pg.stage,
        'sections', coalesce((
          select jsonb_agg(jsonb_build_object('heading', s.heading, 'text', s.content) order by s.position)
          from piece_sections s where s.piece_id = pg.id), '[]'::jsonb)
      ) order by pg.updated_at desc, pg.id)
      from (
        select * from pieces where company_id = co.id
        order by updated_at desc, id
        limit page_size offset (page_no - 1) * page_size
      ) pg), '[]'::jsonb),
    'context_documents', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'content', d.content) order by d.kind, d.id)
      from context_documents d where d.company_id = co.id), '[]'::jsonb),
    'usage', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', u.month, 'calls', u.calls, 'input_tokens', u.input_tokens,
        'output_tokens', u.output_tokens, 'cost_usd', u.cost_usd) order by u.month desc)
      from (
        select to_char(date_trunc('month', created_at), 'YYYY-MM') as month,
          count(*) as calls, sum(input_tokens) as input_tokens,
          sum(output_tokens) as output_tokens, sum(cost_usd) as cost_usd
        from usage_events where company_id = co.id
        group by 1) u), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_read_company(uuid, integer) from public, anon;
grant execute on function public.admin_read_company(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- The log, for admins: 100 rows a page, newest first. This read is logged too.
-- ---------------------------------------------------------------------------
create function public.admin_list_access_log(page integer default 1) returns table (
  id uuid,
  created_at timestamptz,
  admin_id uuid,
  admin_email text,
  client_id uuid,
  client_name text,
  company_id uuid,
  company_name text,
  action text
)
language plpgsql security definer set search_path = public as $$
declare
  page_no integer := least(greatest(coalesce(page, 1), 1), 100000);
begin
  if auth.uid() is null or not is_platform_admin() then
    raise exception 'Not allowed.';
  end if;
  insert into admin_access_log (admin_id, action) values (auth.uid(), 'list_log');
  return query
    select l.id, l.created_at, l.admin_id, p.email, l.client_id, c.name, l.company_id, co.name, l.action
    from admin_access_log l
    left join profiles p on p.id = l.admin_id
    left join clients c on c.id = l.client_id
    left join companies co on co.id = l.company_id
    order by l.created_at desc, l.id
    limit 100 offset (page_no - 1) * 100;
end;
$$;
revoke all on function public.admin_list_access_log(integer) from public, anon;
grant execute on function public.admin_list_access_log(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- The log, for a client owner: only rows of their own client. No admin identity.
-- ---------------------------------------------------------------------------
create function public.client_access_log() returns table (
  created_at timestamptz,
  company_id uuid,
  company_name text,
  action text,
  visitor text
)
language plpgsql security definer set search_path = public as $$
declare
  my_client uuid;
begin
  if auth.uid() is null then
    raise exception 'Only a client owner can read the access log.';
  end if;
  select client_id into my_client from profiles
    where id = auth.uid() and client_role = 'owner' and erased_at is null;
  if my_client is null then
    raise exception 'Only a client owner can read the access log.';
  end if;
  return query
    select l.created_at, l.company_id, co.name, l.action, 'Writ staff'::text
    from admin_access_log l
    left join companies co on co.id = l.company_id
    where l.client_id = my_client
    order by l.created_at desc, l.id
    limit 200;
end;
$$;
revoke all on function public.client_access_log() from public, anon;
grant execute on function public.client_access_log() to authenticated;
