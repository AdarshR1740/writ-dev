-- A row stays with the company, piece, format and person it was made for.
-- The update policies check only that the person is a member of the company named on the row. So a member of one company could
-- point their own section, scope, piece, style profile or repurpose plan at another company's piece or format, if they knew its
-- id. The server functions read by piece_id or format_id alone, so text would cross from one company into the other.
-- The app and the connector never change these columns. This file changes no data.

-- Refuses the change when a signed-in person makes it directly. Inside the security definer functions, and when the database
-- itself clears a link to a deleted row, current_user is the owner, so those are not stopped. Nor are the server functions.
create function public.refuse_row_move() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') then
    raise exception 'a row cannot be moved to another company, piece, format or person';
  end if;
  return new;
end;
$$;

-- Triggers run in the order of their names. "fixed_links" comes before "locks", whose message names the person who is editing.
create trigger piece_sections_fixed_links before update on public.piece_sections for each row
  when (new.company_id is distinct from old.company_id or new.piece_id is distinct from old.piece_id)
  execute function public.refuse_row_move();
create trigger piece_contracts_fixed_links before update on public.piece_contracts for each row
  when (new.company_id is distinct from old.company_id or new.piece_id is distinct from old.piece_id)
  execute function public.refuse_row_move();
create trigger pieces_fixed_links before update on public.pieces for each row
  when (new.company_id is distinct from old.company_id or new.format_id is distinct from old.format_id)
  execute function public.refuse_row_move();
create trigger context_documents_fixed_links before update on public.context_documents for each row
  when (new.company_id is distinct from old.company_id or new.format_id is distinct from old.format_id)
  execute function public.refuse_row_move();
create trigger repurpose_plans_fixed_links before update on public.repurpose_plans for each row
  when (new.company_id is distinct from old.company_id or new.target_format_id is distinct from old.target_format_id
        or new.source_piece_ids is distinct from old.source_piece_ids)
  execute function public.refuse_row_move();

-- These have no parent but the company. A person in two companies could move one out of a company where they may not delete it.
create trigger formats_fixed_links before update on public.formats for each row
  when (new.company_id is distinct from old.company_id) execute function public.refuse_row_move();
create trigger cards_fixed_links before update on public.cards for each row
  when (new.company_id is distinct from old.company_id) execute function public.refuse_row_move();
create trigger sources_fixed_links before update on public.sources for each row
  when (new.company_id is distinct from old.company_id) execute function public.refuse_row_move();

-- A team row belongs to one person: only the role may change. Otherwise an editor could give an owner's row to another account,
-- which takes the owner out and makes that account an owner, or put someone in the company who was never invited.
create trigger memberships_fixed_links before update on public.memberships for each row
  when (new.company_id is distinct from old.company_id or new.user_id is distinct from old.user_id)
  execute function public.refuse_row_move();

-- A card added to a piece as research has no source. Without this rule it could name another company's source, whose title and
-- address would then go into the prompts. The rest of the policy is as before (20261103000000_pieces_contract_research.sql).
drop policy research_items_insert_card on public.research_items;
create policy research_items_insert_card on public.research_items for insert to authenticated
  with check (is_member(company_id) and source_type = 'card' and status = 'unreviewed' and source_id is null
    and exists (select 1 from cards c where c.id = card_id and c.company_id = research_items.company_id)
    and exists (select 1 from pieces p where p.id = piece_id and p.company_id = research_items.company_id));
