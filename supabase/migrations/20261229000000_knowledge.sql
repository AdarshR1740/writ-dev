-- The company's knowledge can be fed and used from an AI app (docs/specs/mcp-knowledge.md).
--
-- Cards, voice rules and sources keep the name of the app they came through. An app can put a source in the library. A finding for a
-- piece can be one of the company's own cards or library sources, in place of a link.

-- ---------------------------------------------------------------------------
-- The app that a card, a rule or a source came through
-- ---------------------------------------------------------------------------

alter table public.cards add column app_name text;
alter table public.voice_memory add column app_name text;
alter table public.sources add column app_name text;

-- The name comes from the sign-in token, as in the history (20261226000000_finish_through_apps.sql), never from the caller.
-- Empty for the web app and for Writ's own server functions.
create function public.note_row_app() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  client text := nullif(auth.jwt() ->> 'client_id', '');
begin
  if tg_op = 'UPDATE' then
    new.app_name := old.app_name;
  else
    new.app_name := case when client is not null then app_name_of(client) end;
  end if;
  return new;
end;
$$;
revoke all on function public.note_row_app() from public, anon, authenticated;
create trigger cards_app before insert or update on public.cards for each row execute function public.note_row_app();
create trigger voice_memory_app before insert or update on public.voice_memory for each row execute function public.note_row_app();
create trigger sources_app before insert or update on public.sources for each row execute function public.note_row_app();

-- ---------------------------------------------------------------------------
-- Small text helpers, used only by the functions below
-- ---------------------------------------------------------------------------

-- The standard form of a link: small letters in the site name, and a slash after a bare site name.
create function public.standard_url(link text) returns text
language sql immutable set search_path = '' as $$
  select case when m is null then link
              else lower(m[1]) || coalesce(m[2], '') || lower(m[3]) || case when m[4] like '/%' then '' else '/' end || m[4] end
    from (select regexp_match(link, '^(https?://)([^/?#]*@)?([^/?#]*)(.*)$', 'i') as m) x
$$;
revoke all on function public.standard_url(text) from public, anon, authenticated;

-- Text for comparing quotes. Capitals, spaces, and the form of quotation marks and dashes do not count.
-- As normalise() in supabase/functions/_shared/web.ts, with a few more marks.
create function public.plain_text(t text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(coalesce(t, '')),
    E'\u2018\u2019\u201a\u201b\u201c\u201d\u201e\u201f\u2010\u2011\u2012\u2013\u2014\u2015\u2212\u00a0\u2007\u202f\ufeff',
    E'\'\'\'\'""""-------    '), '\s+', ' ', 'g'))
$$;
revoke all on function public.plain_text(text) from public, anon, authenticated;

-- Whether the quote is in the text. As quoteFound() in the same file: under 12 characters it proves nothing.
create function public.quote_in_text(quote text, body text) returns boolean
language sql immutable set search_path = '' as $$
  select length(q) >= 12 and strpos(public.plain_text(body), q) > 0
    from (select regexp_replace(public.plain_text(quote), '^\W+|\W+$', '', 'g') as q) x
$$;
revoke all on function public.quote_in_text(text, text) from public, anon, authenticated;

-- What a card says beyond its claim: the numbers of a data point, then the detail without a repeated claim.
-- The second part follows cardDetail() in web/src/lib/cards.ts.
create function public.card_words(c public.cards) returns text
language plpgsql immutable set search_path = '' as $$
declare
  claim text := regexp_replace(btrim(c.claim), '[\s.:;,]+$', '');
  d text := btrim(coalesce(c.detail, ''));
  numbers text;
begin
  -- The detail repeats the claim first, as whole words and whole numbers ("4" is not repeated in "4.5"). A dash goes only when it is
  -- not a minus sign.
  if claim <> '' and lower(left(d, length(claim))) = lower(claim) and substr(d, length(claim) + 1, 2) !~ '^(\w|[.,:]\d)' then
    d := regexp_replace(substr(d, length(claim) + 1), E'^([\\s.:;,]|[\u2013\u2014-](?=\\s))+', '');
  end if;
  if c.type = 'data_point' then
    numbers := concat_ws(', ', nullif(concat_ws(' ', nullif(btrim(c.value), ''), nullif(btrim(c.unit), '')), ''),
                         nullif(btrim(c.period), ''), 'sample: ' || nullif(btrim(c.sample_size), ''));
  end if;
  return concat_ws('. ', nullif(numbers, ''), nullif(d, ''));
end;
$$;
revoke all on function public.card_words(public.cards) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Put a source in the library
-- ---------------------------------------------------------------------------

-- Members cannot insert sources directly. A link that is there already, in either form, is not added twice: it goes into the
-- library, and its text is filled in when it had none. Saved text is replaced only with replace_text.
create function public.add_library_source(target_company uuid, source_url text default null, source_title text default '',
                                          source_published text default '', source_text text default null,
                                          source_tags text[] default '{}', replace_text boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  link text := nullif(btrim(source_url), '');
  heading text := left(btrim(coalesce(source_title, ''), E' \t\r\n'), 300);
  dated text := left(btrim(coalesce(source_published, '')), 100);
  body text := nullif(btrim(source_text, E' \t\r\n'), '');
  labels text[];
  src sources;
  new_id uuid;
  fill boolean;
begin
  if not is_member(target_company) then raise exception 'not a member of this company'; end if;
  if link is not null and (link !~* '^https?://[^\s]+$' or length(link) > 2000) then
    raise exception 'the link must be a full http(s) address';
  end if;
  -- https://known.example@other.example/ opens the second site, and reads like the first.
  if link ~ '^[^:]+://[^/?#]*@' then raise exception 'the link must not hold a user name'; end if;
  if body is not null and length(body) not between 200 and 300000 then raise exception 'the text must have 200 to 300000 characters'; end if;
  if link is null and heading = '' then raise exception 'a source without a link needs a title'; end if;
  -- As the tags of a card in the web app: small letters, no #, each once, at most 10.
  select coalesce(array_agg(b.tag order by b.pos), '{}') into labels from (
    select a.tag, min(a.pos) as pos from (
      select left(btrim(regexp_replace(lower(btrim(u.t)), '^#', '')), 50) as tag, u.o as pos
        from unnest(source_tags[1:100]) with ordinality u(t, o)) a
      where a.tag <> '' group by a.tag order by min(a.pos) limit 10) b;

  if link is not null then
    -- Two calls for the same page wait for each other, also when they write the link differently.
    perform pg_advisory_xact_lock(hashtextextended(target_company::text || ' ' || standard_url(link), 0));
    select * into src from sources where company_id = target_company and standard_url(url) = standard_url(link)
      order by in_library desc, (snapshot is not null) desc, (url = link) desc, created_at, id limit 1 for update;
  end if;
  if body is null and nullif(btrim(src.snapshot), '') is null then raise exception 'the source needs its text'; end if;

  if src.id is not null then
    fill := body is not null and (coalesce(replace_text, false) or nullif(btrim(src.snapshot), '') is null);
    update sources set
      in_library = true,
      snapshot = case when fill then body else snapshot end,
      last_checked = case when fill then now() else last_checked end,
      title = case when heading <> '' and (fill or title in ('', url)) then heading else title end,
      published = case when dated <> '' and (fill or published = '') then dated else published end,
      -- New tags fill up to 10. Tags that are there are never dropped.
      tags = tags || array(select u.l from unnest(labels) with ordinality u(l, o) where u.l <> all (tags) order by u.o
                             limit greatest(10 - cardinality(tags), 0))
      where id = src.id;
    return jsonb_build_object('source_id', src.id, 'existed', true, 'was_in_library', src.in_library, 'text_saved', fill);
  end if;

  insert into sources (company_id, url, title, published, snapshot, origin, in_library, tags, created_by)
    values (target_company, link, coalesce(nullif(heading, ''), link), dated, body, case when link is null then 'paste' else 'url' end,
            true, labels, auth.uid())
    on conflict (company_id, url) where url is not null do nothing
    returning id into new_id;
  -- Research can add the same link at the same moment.
  if new_id is null then raise exception 'this link was added by someone else just now; try again'; end if;
  return jsonb_build_object('source_id', new_id, 'existed', false, 'was_in_library', false, 'text_saved', true);
end;
$$;
revoke all on function public.add_library_source(uuid, text, text, text, text, text[], boolean) from public, anon;
grant execute on function public.add_library_source(uuid, text, text, text, text, text[], boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Own cards and library sources as research
-- ---------------------------------------------------------------------------

-- As in 20261228000000_late_source.sql, with card_id and source_id in a finding. The arguments are the same, so an older server
-- works with it. The answer also has already_there: the cards that were not added again.
create or replace function public.add_research_findings(target_piece uuid, findings jsonb, target_section uuid default null,
                                             auto boolean default false, gap_search boolean default false,
                                             approved boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  s piece_sections;
  f jsonb;
  c cards;
  src sources;
  src_id uuid;
  src_url text;
  src_title text;
  its_card uuid;
  its_words text;
  its_quote text;
  its_type text;
  its_secondary boolean;
  its_quote_status text;
  item_id uuid;
  item_status text;
  item_ids uuid[] := '{}';
  already jsonb := '[]'::jsonb;
  new_sources int := 0;
  n int;
  mode text;
  place text;
  to_piece boolean;
  to_section boolean;
  is_new boolean;
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;

  if jsonb_typeof(findings) is distinct from 'array' then raise exception 'findings must be a list'; end if;
  n := jsonb_array_length(findings);
  if n = 0 then raise exception 'no findings to add'; end if;
  if n > 20 then raise exception 'add at most 20 findings at a time'; end if;

  -- With `approved`, the stage below decides: a format can have no scope step.
  if not approved and not exists (select 1 from piece_contracts where piece_id = p.id and confirmed_at is not null) then
    raise exception 'confirm the reader contract before researching';
  end if;
  -- Each kind of finding has its own switch in the format.
  for f in select * from jsonb_array_elements(findings) loop
    if num_nonnulls(nullif(btrim(f->>'url'), ''), nullif(btrim(f->>'card_id'), ''), nullif(btrim(f->>'source_id'), '')) > 1 then
      raise exception 'each finding needs exactly one of url, card_id or source_id';
    end if;
    if nullif(btrim(f->>'card_id'), '') is not null then
      if not recipe_on(p.recipe, '{research,cards}') then raise exception 'insight and data cards are switched off for this piece'; end if;
    elsif nullif(btrim(f->>'source_id'), '') is not null then
      if not recipe_on(p.recipe, '{research,library}') then raise exception 'the source library is switched off for this piece'; end if;
    -- A source that the writer agreed to is their own source, so a format without web search takes it too.
    elsif not recipe_on(p.recipe, '{research,web_search}') and not (approved and recipe_on(p.recipe, '{research,manual}')) then
      raise exception 'research by search is switched off for this piece';
    end if;
  end loop;

  if target_section is not null then
    select * into s from piece_sections where id = target_section and piece_id = p.id;
    if s.id is null then raise exception 'section not found'; end if;
    if approved then
      if p.stage <> 'writing' then raise exception 'this piece is not being written'; end if;
      if s.status = 'written' then raise exception 'this section is marked as written; open it again first'; end if;
    elsif not recipe_on(p.recipe, '{sections,research}') then raise exception 'section research is switched off for this piece';
    elsif auto then
      if s.status not in ('research', 'brief') then raise exception 'this section is already being written'; end if;
    else
      if s.status <> 'research' then raise exception 'this section''s research is already finished'; end if;
      if p.section_timing = 'just_in_time' and exists (
        select 1 from piece_sections where piece_id = p.id and position < s.position and status <> 'written'
      ) then
        raise exception 'write the earlier sections first (this piece researches one section at a time)';
      end if;
    end if;
  else
    if not recipe_on(p.recipe, '{research,enabled}') then raise exception 'research is switched off for this piece'; end if;
    if p.stage <> 'research' and not (gap_search and p.stage = 'outline' and p.outline_confirmed_at is null) then
      raise exception 'piece-level research is finished';
    end if;
  end if;

  -- Where the draft and the checks look for it: with the piece when it is one section, with the section when sections have their own
  -- research, and in both when there are several sections without research of their own.
  mode := coalesce(p.recipe #>> '{outline,mode}', 'free');
  to_section := s.id is not null and not (approved and mode in ('off', 'beats'));
  to_piece := s.id is null or (approved and (mode in ('off', 'beats') or not recipe_on(p.recipe, '{sections,research}')));

  for f in select * from jsonb_array_elements(findings) loop
    src_id := null;
    its_card := null;
    if nullif(btrim(f->>'card_id'), '') is not null then
      -- The words come from the card itself, whatever else the finding holds.
      select * into c from cards where company_id = p.company_id and id::text = lower(btrim(f->>'card_id'));
      if c.id is null then raise exception 'card not found'; end if;
      its_card := c.id;
      its_words := c.claim;
      its_quote := left(card_words(c), 2000);
      its_type := 'card';
      its_secondary := false;
      its_quote_status := 'cited'; -- as for a card that is added in the web app
    else
      src_url := btrim(coalesce(f->>'url', ''));
      its_words := btrim(coalesce(f->>'statement', ''));
      its_quote := left(coalesce(f->>'quote', ''), 2000);
      its_type := coalesce(f->>'source_type', '');
      its_secondary := coalesce((f->>'secondary')::boolean, false);
      its_quote_status := 'unverified';
      if nullif(btrim(f->>'source_id'), '') is null and (src_url !~* '^https?://[^\s]+$' or length(src_url) > 2000) then
        raise exception 'each finding needs a valid http(s) url, a card_id or a source_id';
      end if;
      if length(its_words) not between 1 and 1200 then
        raise exception 'each finding needs a statement of 1 to 1200 characters';
      end if;
      if its_type not in ('original_research', 'official', 'practitioner', 'critical', 'data', 'web', 'serp') then
        raise exception 'source_type must be one of original_research, official, practitioner, critical, data, web, serp';
      end if;

      if nullif(btrim(f->>'source_id'), '') is not null then
        select * into src from sources where company_id = p.company_id and id::text = lower(btrim(f->>'source_id'));
        if src.id is null then raise exception 'source not found'; end if;
        if not src.in_library then raise exception 'this source is not in the library; put it there first'; end if;
        src_id := src.id;
        -- "verified" means that the quote is in the saved text, not that the page still says it.
        if quote_in_text(its_quote, src.snapshot) then its_quote_status := 'verified'; end if;
      else
        src_title := left(btrim(coalesce(f->>'title', '')), 300);
        select id into src_id from sources where company_id = p.company_id and url = src_url;
        if src_id is null then
          insert into sources (company_id, url, title, published, origin, created_by)
            values (p.company_id, src_url, coalesce(nullif(src_title, ''), src_url), left(coalesce(f->>'published', ''), 100),
                    'search', auth.uid())
            returning id into src_id;
          new_sources := new_sources + 1;
          insert into piece_events (company_id, piece_id, actor, action, detail)
            values (p.company_id, p.id, auth.uid(), 'source_added', jsonb_build_object('source', src_id, 'url', src_url, 'via', 'client'));
        end if;
      end if;
    end if;

    -- What is there already is not added twice: an agreed source with the same statement, and a card in any case. A card that is
    -- waiting or was rejected is approved when the writer now agrees to it.
    -- The section's own item last: its id is the one that the caller gets.
    is_new := false;
    foreach place in array array_remove(array[case when to_piece then 'piece' end, case when to_section then 'section' end], null) loop
      item_id := null;
      select i.id, i.status into item_id, item_status from research_items i
        where i.piece_id = p.id and i.scope = place and (place = 'piece' or i.section_key = s.id::text)
          and case when its_card is not null then i.card_id = its_card
                   else approved and i.source_id = src_id and i.statement = its_words and i.status = 'approved' end
        order by (i.status = 'approved') desc, i.created_at, i.id limit 1;
      if item_id is null then
        insert into research_items (company_id, piece_id, scope, section_key, source_id, card_id, statement, quote, source_type, secondary,
                                    quote_status, status, reviewed_by, reviewed_at)
          values (p.company_id, p.id, place, case when place = 'section' then s.id::text end, src_id, its_card, its_words, its_quote,
                  its_type, its_secondary, its_quote_status,
                  case when approved then 'approved' else 'unreviewed' end, case when approved then auth.uid() end, case when approved then now() end)
          returning id into item_id;
        is_new := true;
      elsif approved and item_status <> 'approved' then
        update research_items set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now() where id = item_id;
        is_new := true;
      end if;
    end loop;
    if approved and is_new then
      insert into piece_events (company_id, piece_id, actor, action, detail)
        values (p.company_id, p.id, auth.uid(), 'research_approved', jsonb_build_object('item', item_id, 'edited', false, 'from', 'late_source'));
    end if;
    if its_card is not null and not is_new then
      already := already || jsonb_build_object('card_id', its_card, 'item_id', item_id, 'status', item_status);
    else
      item_ids := item_ids || item_id;
    end if;
  end loop;

  n := n - jsonb_array_length(already);
  if n > 0 then
    insert into piece_events (company_id, piece_id, actor, action, detail)
      values (p.company_id, p.id, auth.uid(), 'research_searched',
              jsonb_build_object('items', n, 'added', n, 'via', 'client', 'section', s.id));
  end if;
  return jsonb_build_object('added', n, 'new_sources', new_sources, 'item_ids', to_jsonb(item_ids), 'already_there', already);
end;
$$;
