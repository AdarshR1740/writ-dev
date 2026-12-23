-- The "Reads well" check: passages in a section that read as planning notes. Spec: docs/specs/readable-drafts.md.
-- Workflows already saved on formats and pieces have no switch for it. The app and the server count that as on.

alter table public.piece_sections add column if not exists prose_check jsonb;

-- Keep in sync with LONG_FORM in web/src/lib/recipes.ts (a test checks it).
create or replace function public.default_recipe() returns jsonb
language sql immutable as $$
  select '{"base":"long_form","brief":{"keyword":true,"goal":true,"audience":true,"customer":false,"offer":false},"contract":{"mode":"full","ai_thread":true},"research":{"enabled":true,"web_search":true,"max_searches":6,"serp":true,"cards":true,"library":true,"manual":true,"review":true},"analysis":{"enabled":true,"gaps":true,"contract_suggestions":true},"outline":{"mode":"free","template":[],"ai_thread":true,"seo_geo_check":true},"sections":{"research":true,"timing":"just_in_time","reuse_piece_items":true,"brief":true},"writing":{"ai_draft":true},"image_prompts":{"enabled":false},"checks":{"grammar":true,"fact":true,"prose":true,"contract":true,"seo":true,"geo":true,"customer_approval":false},"signoff":{"required":true,"editor_required":false,"final_paste":true,"learn":true}}'::jsonb
$$;

-- The result belongs to the section's own lock, like the other checks. The rest of the trigger is as before.
create or replace function public.guard_section_locks() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  lock_scope text;
  sid uuid := null;
  pid uuid;
  also_outline boolean := false;
begin
  if request_role() <> 'authenticated' or pg_trigger_depth() > 1 then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'INSERT' then
    pid := new.piece_id; lock_scope := 'outline';
  elsif tg_op = 'DELETE' then
    pid := old.piece_id; lock_scope := 'outline';
  else
    pid := new.piece_id;
    if new.position is distinct from old.position or new.purpose is distinct from old.purpose
       or new.level is distinct from old.level or new.depth is distinct from old.depth
       or new.expectation_ids is distinct from old.expectation_ids or new.structure is distinct from old.structure then
      lock_scope := 'outline';
    elsif new.heading is distinct from old.heading or new.content is distinct from old.content
          or new.ai_draft is distinct from old.ai_draft or new.brief is distinct from old.brief or new.points is distinct from old.points
          or new.grammar_check is distinct from old.grammar_check or new.fact_check is distinct from old.fact_check
          or new.contract_check is distinct from old.contract_check or new.prose_check is distinct from old.prose_check then
      lock_scope := 'section'; sid := old.id;
      also_outline := new.heading is distinct from old.heading and new.content is not distinct from old.content
        and new.ai_draft is not distinct from old.ai_draft and new.brief is not distinct from old.brief and new.points is not distinct from old.points
        and new.grammar_check is not distinct from old.grammar_check and new.fact_check is not distinct from old.fact_check
        and new.contract_check is not distinct from old.contract_check and new.prose_check is not distinct from old.prose_check;
    else
      return new;
    end if;
  end if;
  perform assert_unlocked(pid, lock_scope, sid);
  if also_outline then perform assert_unlocked(pid, 'outline', null); end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- And it counts as a change to the section. The rest of the trigger is as before.
create or replace function public.track_section_versions() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform bump_step_version(new.piece_id, 'outline');
  elsif tg_op = 'DELETE' then
    perform bump_step_version(old.piece_id, 'outline');
  else
    if new.position is distinct from old.position or new.purpose is distinct from old.purpose
       or new.level is distinct from old.level or new.depth is distinct from old.depth
       or new.expectation_ids is distinct from old.expectation_ids or new.structure is distinct from old.structure
       or new.heading is distinct from old.heading then
      perform bump_step_version(new.piece_id, 'outline');
    end if;
    if new.heading is distinct from old.heading or new.content is distinct from old.content
       or new.ai_draft is distinct from old.ai_draft or new.brief is distinct from old.brief or new.points is distinct from old.points
       or new.grammar_check is distinct from old.grammar_check or new.fact_check is distinct from old.fact_check
       or new.contract_check is distinct from old.contract_check or new.prose_check is distinct from old.prose_check then
      perform bump_step_version(new.piece_id, 'section', old.id);
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
