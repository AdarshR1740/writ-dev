-- Only editors create, change or delete a company's formats. Members can still see them and start pieces in them.
-- Before this, one policy ("formats_all") let any member write. Changing a recipe was already editor-only (a trigger);
-- this closes the rest: adding a format, renaming it, and deleting it.

drop policy formats_all on public.formats;

create policy formats_select on public.formats for select to authenticated using (is_member(company_id));
create policy formats_insert on public.formats for insert to authenticated with check (is_editor(company_id));
create policy formats_update on public.formats for update to authenticated
  using (is_editor(company_id)) with check (is_editor(company_id));
create policy formats_delete on public.formats for delete to authenticated using (is_editor(company_id));
