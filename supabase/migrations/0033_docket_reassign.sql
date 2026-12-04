-- Handing a docket task to someone else: the person giving it away is the
-- current assignee, and after the change the row belongs to someone else. The
-- edit rule only needs the NEW assignee to be someone you're allowed to see.

drop policy if exists "docket tasks editable" on docket_tasks;

create policy "docket tasks editable" on docket_tasks
  for update to authenticated
  using (
    assignee_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
    or (created_by_staff_id = current_staff_id() and can_see_staff(assignee_staff_id))
  )
  with check (
    current_staff_role() is not null
    and can_see_staff(assignee_staff_id)
  );
