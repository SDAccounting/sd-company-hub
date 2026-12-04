-- Restricted staff: some people (starting with Muhammad) should only be visible
-- to admins and to the specific people named as their viewers (starting with
-- Lesley). Viewers can SEE but not change.
--
--   * The person's name drops out of every staff list and dropdown for everyone else.
--   * Docket tasks assigned to them are visible only to them, admins and viewers.
--   * Cleanup years assigned to them are visible to viewers as well as admins.
--
-- Timesheets are unchanged (own entries, plus admins and managers).

alter table staff add column if not exists restricted boolean not null default false;

create table if not exists staff_restricted_viewers (
  staff_id uuid not null references staff (id) on delete cascade,
  viewer_staff_id uuid not null references staff (id) on delete cascade,
  primary key (staff_id, viewer_staff_id)
);

alter table staff_restricted_viewers enable row level security;

create policy "restricted viewers managed by admins" on staff_restricted_viewers
  for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');

create policy "viewers can see their own grants" on staff_restricted_viewers
  for select to authenticated using (viewer_staff_id = current_staff_id());

-- True when the signed-in person is allowed to know this staff member exists.
create or replace function can_see_staff(target uuid)
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from staff s
    where s.id = target
      and (
        not s.restricted
        or s.id = current_staff_id()
        or current_staff_role() = 'admin'
        or exists (
          select 1 from staff_restricted_viewers v
          where v.staff_id = s.id and v.viewer_staff_id = current_staff_id()
        )
      )
  );
$$;

-- True when the signed-in person has been named as a viewer of this staff member.
create or replace function is_staff_viewer(target uuid)
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from staff_restricted_viewers v
    where v.staff_id = target and v.viewer_staff_id = current_staff_id()
  );
$$;

-- The staff list itself.
drop policy if exists "staff readable by authenticated users" on staff;
create policy "staff readable unless restricted" on staff
  for select to authenticated using (can_see_staff(id));

-- Docket tasks.
drop policy if exists "docket tasks readable by assignee, creator and admins" on docket_tasks;
drop policy if exists "any staff can add a docket task" on docket_tasks;
drop policy if exists "docket tasks editable by assignee, creator and admins" on docket_tasks;
drop policy if exists "docket tasks deletable by assignee, creator and admins" on docket_tasks;

create policy "docket tasks readable" on docket_tasks
  for select to authenticated
  using (
    assignee_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
    or is_staff_viewer(assignee_staff_id)
    or (created_by_staff_id = current_staff_id() and can_see_staff(assignee_staff_id))
  );

create policy "docket tasks addable" on docket_tasks
  for insert to authenticated
  with check (
    current_staff_role() is not null
    and created_by_staff_id = current_staff_id()
    and can_see_staff(assignee_staff_id)
  );

create policy "docket tasks editable" on docket_tasks
  for update to authenticated
  using (
    assignee_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
    or (created_by_staff_id = current_staff_id() and can_see_staff(assignee_staff_id))
  )
  with check (
    assignee_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
    or (created_by_staff_id = current_staff_id() and can_see_staff(assignee_staff_id))
  );

create policy "docket tasks deletable" on docket_tasks
  for delete to authenticated
  using (
    assignee_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
    or (created_by_staff_id = current_staff_id() and can_see_staff(assignee_staff_id))
  );

-- Cleanup years assigned to a restricted person: viewers can read them.
drop policy if exists "cleanup engagements readable by admin or assignee" on cleanup_engagements;
create policy "cleanup engagements readable by admin, assignee or viewer" on cleanup_engagements
  for select to authenticated
  using (
    current_staff_role() = 'admin'
    or (has_module_access('cleanup_ops') and assigned_staff_id = current_staff_id())
    or (has_module_access('cleanup_ops') and is_staff_viewer(assigned_staff_id))
  );

create policy "cleanup accounts readable by viewers" on cleanup_engagement_accounts
  for select to authenticated
  using (
    has_module_access('cleanup_ops')
    and exists (
      select 1 from cleanup_engagements e
      where e.id = cleanup_engagement_accounts.engagement_id and is_staff_viewer(e.assigned_staff_id)
    )
  );

create policy "cleanup steps readable by viewers" on cleanup_checklist_items
  for select to authenticated
  using (
    has_module_access('cleanup_ops')
    and not admin_only
    and exists (
      select 1 from cleanup_engagements e
      where e.id = cleanup_checklist_items.engagement_id and is_staff_viewer(e.assigned_staff_id)
    )
  );

-- Muhammad is restricted; Lesley can see him.
update staff set restricted = true where full_name = 'Muhammad Zubair';

insert into staff_restricted_viewers (staff_id, viewer_staff_id)
select m.id, l.id
from staff m, staff l
where m.full_name = 'Muhammad Zubair' and l.full_name = 'Lesley'
on conflict do nothing;
