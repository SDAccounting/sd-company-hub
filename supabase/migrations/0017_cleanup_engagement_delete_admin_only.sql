-- Creating and deleting engagements is an admin job. Anyone with Cleanup Ops
-- access can still read engagements and update them (status, assignee).
-- Before this, the single "manageable with module access" policy let any
-- granted staff member delete an engagement straight through the API.

drop policy "cleanup engagements manageable with module access" on cleanup_engagements;

create policy "cleanup engagements readable with module access"
  on cleanup_engagements for select to authenticated
  using (has_module_access('cleanup_ops'));

create policy "cleanup engagements updatable with module access"
  on cleanup_engagements for update to authenticated
  using (has_module_access('cleanup_ops')) with check (has_module_access('cleanup_ops'));

create policy "cleanup engagements insertable by admins"
  on cleanup_engagements for insert to authenticated
  with check (current_staff_role() = 'admin');

create policy "cleanup engagements deletable by admins"
  on cleanup_engagements for delete to authenticated
  using (current_staff_role() = 'admin');
