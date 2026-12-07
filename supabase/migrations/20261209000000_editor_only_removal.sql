-- Only editors remove people, delete insight/data cards, and delete house-file inputs.
-- Members could before: leave a company, delete cards, delete inputs.
-- The protect_last_editor trigger still stops the last editor from leaving.

drop policy if exists memberships_delete on public.memberships;
create policy memberships_delete on public.memberships for delete to authenticated
  using (is_editor(company_id));

drop policy if exists cards_delete on public.cards;
create policy cards_delete on public.cards for delete to authenticated
  using (is_editor(company_id));

drop policy if exists context_inputs_delete on public.context_inputs;
create policy context_inputs_delete on public.context_inputs for delete to authenticated
  using (is_editor(company_id));
