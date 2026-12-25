-- Planning a piece from an AI app: quotes checked against their page, going back a step, and changing the brief.
-- Numbers in brackets are the acceptance criteria of docs/specs/mcp-planning.md.

-- ---------------------------------------------------------------------------------------------------------------------------
-- 1. Quote checks
-- ---------------------------------------------------------------------------------------------------------------------------

-- What Writ found when it looked for the quote on the page of the link. Empty: it has not looked.
alter table public.research_items
  add column quote_check text check (quote_check in ('found', 'not_found', 'page_unread')),
  add column quote_checked_at timestamptz;

-- The result of a check is not a change that somebody has to read again (15). The rest is as before.
create or replace function public.track_research_versions() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  results constant text[] := array['quote_status', 'quote_check', 'quote_checked_at'];
begin
  if tg_op = 'UPDATE' then
    if to_jsonb(new) - results = to_jsonb(old) - results then return new; end if;
  end if;
  perform bump_step_version(case when tg_op = 'DELETE' then old.piece_id else new.piece_id end, 'research');
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- A check is about the link of the source. A member who could change the link could have a page of their own checked, and then
-- put the old link back (2). Only a direct change is refused: the functions run as the owner.
create function public.keep_source_link() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then raise exception 'the link of a source cannot be changed'; end if;
  return new;
end;
$$;
create trigger sources_keep_link before update on public.sources for each row
  when (new.url is distinct from old.url) execute function public.keep_source_link();

-- A member adds a card to the research directly, so the mark on its quote is fixed here too. The rest is as before.
drop policy research_items_insert_card on public.research_items;
create policy research_items_insert_card on public.research_items for insert to authenticated
  with check (is_member(company_id) and source_type = 'card' and status = 'unreviewed' and source_id is null
    and quote_status = 'cited' and quote_check is null and quote_checked_at is null
    and exists (select 1 from cards c where c.id = card_id and c.company_id = research_items.company_id)
    and exists (select 1 from pieces p where p.id = piece_id and p.company_id = research_items.company_id));

-- Stores what Writ's server found: [{ item, url, quote, result }]. A result counts only for the link and the quote that were checked
-- (13), and goes to the copies of the quote in the same piece (14). A quote that was checked in another way is left alone (11), and a
-- page that cannot be read now does not take away what was found before (1).
create function public.save_quote_checks(target_piece uuid, results jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  f jsonb;
  src uuid;
  n integer;
  saved integer := 0;
begin
  perform 1 from pieces where id = target_piece and stage <> 'done' for update;
  if not found then raise exception 'this piece is signed off, or does not exist'; end if;
  for f in select * from jsonb_array_elements(results) loop
    select s.id into src from research_items r join sources s on s.id = r.source_id
      where r.id = (f ->> 'item')::uuid and r.piece_id = target_piece and s.url = f ->> 'url';
    if src is null then continue; end if;
    update research_items set quote_check = f ->> 'result', quote_checked_at = now(),
        quote_status = case when f ->> 'result' = 'found' then 'verified' else 'unverified' end
      where piece_id = target_piece and source_id = src and quote = f ->> 'quote' and source_type <> 'card'
        and (quote_status = 'unverified' or (quote_check is not null and f ->> 'result' <> 'page_unread'));
    get diagnostics n = row_count;
    saved := saved + least(n, 1);
  end loop;
  return saved;
end;
$$;
revoke execute on function public.save_quote_checks(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_quote_checks(uuid, jsonb) to service_role;

-- Puts another quote in place of one that was not found (12). It starts without a result, whatever the caller says.
create function public.correct_quote(item uuid, new_quote text, writer_approved boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  r research_items;
  q text := btrim(coalesce(new_quote, ''));
begin
  select * into r from research_items where id = item for update;
  if r.id is null or not is_member(r.company_id) then raise exception 'item not found'; end if;
  if exists (select 1 from pieces where id = r.piece_id and stage = 'done') then raise exception 'this piece is signed off'; end if;
  if r.source_type = 'card' or r.quote_status <> 'unverified'
     or not exists (select 1 from sources where id = r.source_id and url is not null) then
    raise exception 'this quote was checked in another way already';
  end if;
  if r.status = 'rejected' then raise exception 'this item was rejected'; end if;
  if r.status = 'approved' and not coalesce(writer_approved, false) then raise exception 'this item is approved'; end if;
  if length(q) not between 1 and 2000 then raise exception 'a quote has 1 to 2000 characters'; end if;
  if q = r.quote then return; end if;
  update research_items set quote = q, quote_check = null, quote_checked_at = null
    where piece_id = r.piece_id and source_id = r.source_id and quote = r.quote and source_type <> 'card' and quote_status = 'unverified'
      and (id = r.id or status = r.status);
  insert into piece_events (company_id, piece_id, actor, action, detail)
    values (r.company_id, r.piece_id, auth.uid(), 'quote_corrected', jsonb_build_object('item', r.id, 'from', r.quote, 'to', q));
end;
$$;
revoke execute on function public.correct_quote(uuid, text, boolean) from public, anon;
grant execute on function public.correct_quote(uuid, text, boolean) to authenticated;

-- The form in which quotes are compared (3), as compact() in supabase/functions/_shared/web.ts: a minus sign before a number is marked,
-- and a space next to a mark does not count.
create function public.quote_form(t text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(public.plain_text(t),
    '(^|[ ("''])-(?=\.?[0-9])', E'\\1\u2212', 'g'), E'(^|[ ("''\u2212])\\.(?=[0-9])', '\10.', 'g'),
    ' (?=''s(?![[:alnum:]]))', '', 'g'), E' ?([^[:alnum:]_\u2212'' ]) ?', '\1', 'g')
$$;
revoke all on function public.quote_form(text) from public, anon, authenticated;

-- Whether the quote is in the text, as quoteFinder() in the same file: a match never starts or ends inside a word or a number.
create or replace function public.quote_in_text(quote text, body text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  q text := public.quote_form(regexp_replace(public.plain_text(quote),
    E'^([\\s"\',;:!?()\\[\\]\u2026]|-(?!\\.?[0-9])|\\.(?![0-9]))+|[\\s"\'.,;:!?()\\[\\]\u2026-]+$', '', 'g'));
  b text;
begin
  if length(q) < 12 or length(quote) > 2000 then return false; end if;
  b := public.quote_form(body);
  if strpos(b, q) = 0 then return false; end if;
  return b ~ (case when q ~ E'^[[:alnum:]_\u2212]' then E'(?<![[:alnum:]_\u2212])(?<![[:alnum:]_]'')' else '' end
    || case when q ~ '^[0-9]' then '(?<![0-9][.,:])' else '' end
    || case when q ~ '^[0-9]{3}(?![0-9])' then '(?<!(^|[^0-9])[0-9]{1,3} )' else '' end
    || regexp_replace(q, E'([^[:alnum:]_\u2212 ])', '\\\1', 'g')
    || case when q ~ '[[:alnum:]_]$' then '(?![[:alnum:]_])(?!''[[:alnum:]_])' else '' end
    || case when q ~ '[0-9]$' then '(?![.,:][0-9])' else '' end
    || case when q ~ '(^|[^0-9])[0-9]{1,3}$' then '(?! [0-9]{3}(?![0-9]))' else '' end);
end;
$$;

-- As cardDetail() in web/src/lib/cards.ts: "4" is not repeated in "4 000", nor "can" in "can't". The rest is as before.
create or replace function public.card_words(c public.cards) returns text
language plpgsql immutable set search_path = '' as $$
declare
  claim text := regexp_replace(btrim(c.claim), '[\s.:;,]+$', '');
  d text := btrim(coalesce(c.detail, ''));
  numbers text;
begin
  -- The detail repeats the claim first, as whole words and whole numbers ("4" is not repeated in "4.5"). A dash goes only when it is
  -- not a minus sign.
  if claim <> '' and lower(left(d, length(claim))) = lower(claim) and substr(d, length(claim) + 1, 2) !~ E'^(\\w|[.,:]\\d|[\'\u2019][[:alpha:]])'
     and not (claim ~ '\d$' and substr(d, length(claim) + 1, 5) ~ '^\s\d{3}(?!\d)') then
    d := regexp_replace(substr(d, length(claim) + 1), E'^([\\s.:;,]|[\u2013\u2014-](?=\\s))+', '');
  end if;
  if c.type = 'data_point' then
    numbers := concat_ws(', ', nullif(concat_ws(' ', nullif(btrim(c.value), ''), nullif(btrim(c.unit), '')), ''),
                         nullif(btrim(c.period), ''), 'sample: ' || nullif(btrim(c.sample_size), ''));
  end if;
  return concat_ws('. ', nullif(numbers, ''), nullif(d, ''));
end;
$$;

-- A copy keeps what is known about its quote (14). Before, a copy in a section said "cited", also for a quote that nobody had checked.
create or replace function public.use_piece_item(item uuid, target_section uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r research_items;
  s piece_sections;
begin
  select * into r from research_items where id = item;
  select * into s from piece_sections where id = target_section;
  if r.id is null or s.id is null or r.piece_id <> s.piece_id or not is_member(s.company_id) then
    raise exception 'item not found';
  end if;
  if r.status <> 'approved' then raise exception 'only approved items can be reused'; end if;
  if exists (select 1 from research_items where piece_id = s.piece_id and scope = 'section'
             and section_key = s.id::text and statement = r.statement) then
    return;
  end if;
  insert into research_items (company_id, piece_id, scope, section_key, source_id, card_id, statement, quote,
                              source_type, secondary, quote_status, quote_check, quote_checked_at, status, edited, reviewed_by, reviewed_at)
    values (r.company_id, r.piece_id, 'section', s.id::text, r.source_id, r.card_id, r.statement, r.quote,
            r.source_type, r.secondary, r.quote_status, r.quote_check, r.quote_checked_at, 'approved', r.edited, auth.uid(), now());
end;
$$;

create or replace function public.carry_items(target_piece uuid, item_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  n integer;
begin
  select * into p from pieces where id = target_piece;
  insert into research_items (company_id, piece_id, scope, source_id, card_id, statement, quote, source_type, secondary,
                              quote_status, quote_check, quote_checked_at, status, edited, reviewed_by, reviewed_at, carried_from)
    select p.company_id, p.id, 'piece', r.source_id, r.card_id, r.statement, r.quote, r.source_type, r.secondary,
           r.quote_status, r.quote_check, r.quote_checked_at, 'approved', r.edited, r.reviewed_by, r.reviewed_at, r.id
      from research_items r
     where r.id = any (item_ids) and r.company_id = p.company_id and r.status = 'approved'
       and not exists (select 1 from research_items x where x.piece_id = p.id and x.carried_from = r.id);
  get diagnostics n = row_count;
  return n;
end;
$$;

update public.research_items c set quote_status = r.quote_status
  from public.research_items r
  where c.scope = 'section' and c.quote_status = 'cited' and c.source_type <> 'card'
    and r.piece_id = c.piece_id and r.scope = 'piece' and r.source_id = c.source_id and r.statement = c.statement and r.quote = c.quote
    and r.quote_status <> 'cited';

-- ---------------------------------------------------------------------------------------------------------------------------
-- 2. Going back a step
-- ---------------------------------------------------------------------------------------------------------------------------

-- Opens a step again, and every step after it, in one go. The present functions do the work, and record it.
create function public.reopen_step(target_piece uuid, step text) returns text
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  steps constant text[] := array['contract', 'research', 'outline', 'writing'];
  target text := case step when 'scope' then 'contract' else step end;
  no_outline boolean;
  s record;
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  if step is null or step not in ('scope', 'research', 'outline') then raise exception 'step is scope, research or outline'; end if;
  if p.stage = 'done' then raise exception 'this piece is signed off'; end if;
  no_outline := coalesce(p.recipe #>> '{outline,mode}', 'free') = 'off';
  if (step = 'scope' and p.recipe #>> '{contract,mode}' = 'off') or (step = 'research' and not recipe_on(p.recipe, '{research,enabled}'))
     or (step = 'outline' and no_outline) then
    raise exception 'this format has no % step', step;
  end if;
  if p.stage = target then raise exception 'the % is open already', step; end if;
  if array_position(steps, p.stage) < array_position(steps, target) then
    raise exception 'this piece is still at the %', case p.stage when 'contract' then 'scope' else p.stage end;
  end if;
  if no_outline and exists (select 1 from piece_sections where piece_id = p.id and btrim(content) <> '') then
    raise exception 'this piece has text, and its format has no outline to go back to';
  end if;
  -- Nobody may be at work in what this changes (23).
  perform assert_unlocked(p.id, x) from unnest(array['scope', 'research', 'outline', 'final']) x;
  for s in select id from piece_sections where piece_id = p.id loop perform assert_unlocked(p.id, 'section', s.id); end loop;

  if p.stage = 'writing' and not no_outline then perform reopen_outline(p.id); end if;
  if step = 'scope' then perform reopen_contract(p.id); elsif step = 'research' then perform reopen_piece_research(p.id); end if;
  return (select stage from pieces where id = p.id);
end;
$$;
revoke execute on function public.reopen_step(uuid, text) from public, anon;
grant execute on function public.reopen_step(uuid, text) to authenticated;

-- Saving an outline deletes the sections that are left out. With remove_sections false it refuses when that would lose text or research
-- (26). Left out, it does as before: the web app asks its own question. The rest is as before.
drop function public.save_outline(uuid, jsonb);
create function public.save_outline(target_piece uuid, sections jsonb, remove_sections boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  s jsonb;
  i integer := 0;
  sid uuid;
  keep uuid[] := '{}';
  lvl smallint;
  dpt text;
  beats jsonb;
  gone record;
  lost text[] := '{}';
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  if p.outline_confirmed_at is not null then raise exception 'the outline is confirmed; reopen it first'; end if;
  if jsonb_typeof(sections) <> 'array' then raise exception 'sections must be a list'; end if;
  if p.recipe #>> '{outline,mode}' = 'beats' then
    -- A post has one section, and saving its plan changes only its beats. The row is never replaced: that would delete the text.
    if jsonb_array_length(sections) <> 1 then raise exception 'a post has exactly one section'; end if;
    s := sections -> 0;
    if jsonb_typeof(s -> 'structure') is distinct from 'array' then raise exception 'beats must be a list'; end if;
    select jsonb_agg(jsonb_build_object('type', 'beat', 'name', trim(coalesce(b ->> 'name', '')), 'note', trim(coalesce(b ->> 'note', ''))) order by ord)
      into beats from jsonb_array_elements(s -> 'structure') with ordinality as t(b, ord)
      where trim(coalesce(b ->> 'name', '')) <> '' or trim(coalesce(b ->> 'note', '')) <> '';
    if jsonb_array_length(beats) > 8 then raise exception 'a post can have at most 8 beats'; end if;
    if exists (select 1 from jsonb_array_elements(beats) b where length(b ->> 'name') > 60) then
      raise exception 'a beat name can have at most 60 characters';
    end if;
    if exists (select 1 from jsonb_array_elements(beats) b where length(b ->> 'note') > 300) then
      raise exception 'a beat line can have at most 300 characters';
    end if;
    update piece_sections set structure = beats where piece_id = target_piece;
    if not found then raise exception 'this post has no section yet; finish the earlier steps first'; end if;
    return;
  end if;
  for s in select * from jsonb_array_elements(sections) loop
    i := i + 1;
    sid := null;
    lvl := nullif(trim(s ->> 'level'), '')::smallint;
    if lvl is not null and lvl not in (2, 3) then raise exception 'a heading level is 2 or 3'; end if;
    dpt := nullif(trim(s ->> 'depth'), '');
    if dpt is not null and dpt not in ('short', 'standard', 'deep') then raise exception 'depth is short, standard or deep'; end if;
    if (s ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select id into sid from piece_sections where id = (s ->> 'id')::uuid and piece_id = target_piece;
    end if;
    if sid is not null then
      update piece_sections set
        position = i,
        heading = trim(s ->> 'heading'),
        purpose = coalesce(s ->> 'purpose', ''),
        expectation_ids = coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(s -> 'expectation_ids', '[]'::jsonb)) x), '{}'),
        structure = case when jsonb_typeof(s -> 'structure') = 'array' and jsonb_array_length(s -> 'structure') > 0 then s -> 'structure' end,
        level = coalesce(lvl, level),
        depth = coalesce(dpt, depth)
        where id = sid;
    else
      insert into piece_sections (company_id, piece_id, position, heading, purpose, expectation_ids, structure, status, level, depth)
        values (p.company_id, target_piece, i, trim(s ->> 'heading'), coalesce(s ->> 'purpose', ''),
                coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(s -> 'expectation_ids', '[]'::jsonb)) x), '{}'),
                case when jsonb_typeof(s -> 'structure') = 'array' and jsonb_array_length(s -> 'structure') > 0 then s -> 'structure' end,
                first_section_status(p.recipe), coalesce(lvl, 2), coalesce(dpt, 'standard'))
        returning id into sid;
    end if;
    keep := keep || sid;
  end loop;
  if remove_sections is not null then
    -- The rows are locked first, so text that arrives now waits, and is not deleted unseen.
    for gone in select id, heading, content from piece_sections where piece_id = target_piece and id <> all (keep) order by position for update loop
      perform assert_unlocked(target_piece, 'section', gone.id);
      select count(*) into i from research_items where piece_id = target_piece and scope = 'section' and section_key = gone.id::text;
      if btrim(gone.content) <> '' or i > 0 then
        lost := lost || format('"%s" (%s words, %s research items)', gone.heading,
          case when btrim(gone.content) = '' then 0 else array_length(regexp_split_to_array(btrim(gone.content), '\s+'), 1) end, i);
      end if;
    end loop;
    if not remove_sections and cardinality(lost) > 0 then
      raise exception 'this outline leaves out sections that would be deleted for good: %', array_to_string(lost, ', ');
    end if;
  end if;
  -- A section that is removed takes its own research with it: the items are keyed by the section's id with no foreign key,
  -- so nothing else would delete them and they would stay in the piece for good.
  delete from research_items where piece_id = target_piece and scope = 'section'
    and section_key in (select id::text from piece_sections where piece_id = target_piece and id <> all (keep));
  delete from piece_sections where piece_id = target_piece and id <> all (keep);
  -- Sub-headings only in a free outline, and never before the first main heading. Raising undoes the whole save.
  if exists (select 1 from piece_sections where piece_id = target_piece and level = 3) then
    if p.recipe #>> '{outline,mode}' is distinct from 'free' then raise exception 'sub-headings are only available in a free outline'; end if;
    if (select level from piece_sections where piece_id = target_piece order by position limit 1) = 3 then
      raise exception 'the outline has to start with a main heading';
    end if;
  end if;
end;
$$;
revoke execute on function public.save_outline(uuid, jsonb, boolean) from public, anon;
grant execute on function public.save_outline(uuid, jsonb, boolean) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------------
-- 3. Changing the brief
-- ---------------------------------------------------------------------------------------------------------------------------

-- Changes only the fields that are sent. Returns the names of those that differ. The locks are checked by the triggers (34).
create function public.update_brief(target_piece uuid, changes jsonb) returns text[]
language plpgsql security definer set search_path = public as $$
declare
  p pieces;
  k text;
  was text;
  v text;
  changed jsonb := '{}';
  extra jsonb;
begin
  select * into p from pieces where id = target_piece for update;
  if p.id is null or not is_member(p.company_id) then raise exception 'piece not found'; end if;
  if p.stage = 'done' then raise exception 'this piece is signed off'; end if;
  if p.outline_confirmed_at is not null and p.recipe #>> '{outline,mode}' is distinct from 'off' then
    raise exception 'the outline is confirmed; reopen it first';
  end if;
  if jsonb_typeof(changes) is distinct from 'object' then raise exception 'changes must be an object'; end if;
  extra := coalesce(p.brief_extra, '{}');
  for k, v in select * from jsonb_each_text(changes) loop
    v := btrim(coalesce(v, ''), E' \t\r\n');
    was := case k when 'title' then p.title when 'topic' then p.topic when 'goal' then p.goal when 'audience' then p.audience_notes
                  when 'keyword' then p.primary_keyword else coalesce(extra ->> k, '') end;
    if k not in ('title', 'topic', 'goal', 'audience', 'keyword', 'customer', 'approval_contact', 'offer', 'cta') then
      raise exception 'the brief has no field "%"', k;
    end if;
    if k in ('title', 'topic') and v = '' then raise exception 'the % cannot be empty', k; end if;
    if k = 'title' and length(v) > 200 then raise exception 'the title has at most 200 characters'; end if;
    if k in ('customer', 'approval_contact', 'offer', 'cta') then
      if length(v) > 500 then raise exception 'the field % has at most 500 characters', k; end if;
      extra := case when v = '' then extra - k else extra || jsonb_build_object(k, v) end;
    end if;
    if v is distinct from was then changed := changed || jsonb_build_object(k, jsonb_build_object('from', was, 'to', v)); end if;
  end loop;
  if changed = '{}' then return '{}'; end if;
  update pieces set
      title = coalesce(changed #>> '{title,to}', title), topic = coalesce(changed #>> '{topic,to}', topic),
      goal = coalesce(changed #>> '{goal,to}', goal), audience_notes = coalesce(changed #>> '{audience,to}', audience_notes),
      primary_keyword = coalesce(changed #>> '{keyword,to}', primary_keyword), brief_extra = extra
    where id = p.id;
  -- A piece with one section has its title as that section's heading (33).
  if changed ? 'title' and p.recipe #>> '{outline,mode}' in ('off', 'beats') then
    update piece_sections set heading = changed #>> '{title,to}' where piece_id = p.id and heading = p.title;
  end if;
  insert into piece_events (company_id, piece_id, actor, action, detail) values (p.company_id, p.id, auth.uid(), 'brief_changed', changed);
  return array(select jsonb_object_keys(changed) order by 1);
end;
$$;
revoke execute on function public.update_brief(uuid, jsonb) from public, anon;
grant execute on function public.update_brief(uuid, jsonb) to authenticated;
