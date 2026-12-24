-- The outline's alignment check: does the outline still fit the idea, and does it answer the core question?
-- Spec: docs/specs/outline-redesign.md.
-- This file adds one column and one function, and replaces one trigger function. No saved format, piece or result is
-- changed, so the previous release still works.
-- Kept until a later release drops them, so that a rollback works: pieces.analysis, pieces.seo_geo_outline,
-- apply_alignment_fixes, undo_alignment_fixes, and the outline settings in default_recipe() that the app no longer uses.

-- The last result: when, the verdict, the core question, the problems, what was skipped, and the two fingerprints below as they
-- were when the check read the piece.
alter table public.pieces add column outline_alignment jsonb;

-- Two fingerprints of what the check reads. The app, the server function and the connector compare a saved result with these, so
-- they always agree on "out of date", and on which part changed.
--   outline  the sections in order: heading, direction, level and linked points
--   scope    the title, topic, keyword, goal and audience, the core question and the scope points
-- Only what the check reads counts: a section's text, research, content plan and depth do not.
create function public.outline_basis(target_piece uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p pieces;
  outline_part jsonb;
  scope_part jsonb;
begin
  select * into p from pieces where id = target_piece;
  -- A member of the company, or Writ's own server functions. The same answer for "no such piece" and "not yours".
  if p.id is null or not (is_member(p.company_id) or request_role() = 'service_role') then raise exception 'piece not found'; end if;
  -- The order of the sections counts, not their position numbers. The order in which points were linked does not count.
  select coalesce(jsonb_agg(jsonb_build_array(s.heading, s.purpose, s.level,
                    (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from unnest(s.expectation_ids) x))
                  order by s.position, s.id), '[]'::jsonb)
    into outline_part from piece_sections s where s.piece_id = target_piece;
  select jsonb_build_array(p.title, p.topic, p.primary_keyword, p.goal, p.audience_notes,
           (select jsonb_build_array(c.core_question, c.expectations) from piece_contracts c where c.piece_id = target_piece))
    into scope_part;
  return jsonb_build_object('outline', md5(outline_part::text), 'scope', md5(scope_part::text));
end;
$$;
revoke execute on function public.outline_basis(uuid) from public, anon;
grant execute on function public.outline_basis(uuid) to authenticated, service_role;

-- The result belongs to the outline's lock. The rest of the trigger is as before (20261130000000_lock_every_step.sql).
-- track_piece_versions is left alone on purpose: a check is not an edit, and counting it as one would make Claude's next save of
-- the outline be refused.
create or replace function public.guard_piece_locks() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if request_role() = 'authenticated' then
    if new.analysis is distinct from old.analysis or new.outline_confirmed_at is distinct from old.outline_confirmed_at
       or new.title is distinct from old.title or new.primary_keyword is distinct from old.primary_keyword
       or new.seo_geo_outline is distinct from old.seo_geo_outline or new.outline_alignment is distinct from old.outline_alignment then
      perform assert_unlocked(new.id, 'outline', null);
    end if;
    if new.topic is distinct from old.topic or new.goal is distinct from old.goal or new.audience_notes is distinct from old.audience_notes
       or new.format_id is distinct from old.format_id or new.section_timing is distinct from old.section_timing
       or new.recipe is distinct from old.recipe or new.brief_extra is distinct from old.brief_extra then
      perform assert_unlocked(new.id, 'scope', null);
    end if;
    if new.final_check is distinct from old.final_check or new.final_text is distinct from old.final_text
       or new.seo_geo_final is distinct from old.seo_geo_final or new.customer_approval is distinct from old.customer_approval
       or new.signed_off_by is distinct from old.signed_off_by or new.signed_off_at is distinct from old.signed_off_at then
      perform assert_unlocked(new.id, 'final', null);
    end if;
  end if;
  return new;
end;
$$;
