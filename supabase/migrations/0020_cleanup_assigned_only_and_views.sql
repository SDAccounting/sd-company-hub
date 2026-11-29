-- Cleanup Ops parity with the old app:
--   1. Staff only see the cleanup years ASSIGNED to them (admins see all). Before
--      this, anyone with Cleanup Ops access saw every engagement.
--   2. Progress view gains "last activity"; a new hours-per-engagement view backs
--      the tracker's Hours column and the Hours tab.

-- ---- engagements: admin sees all, granted staff see only their own years ----
-- Self-contained: also installs the admin-only insert/delete rules from 0017, so
-- it doesn't matter whether 0017 was run first.
drop policy if exists "cleanup engagements manageable with module access" on cleanup_engagements;
drop policy if exists "cleanup engagements readable with module access" on cleanup_engagements;
drop policy if exists "cleanup engagements updatable with module access" on cleanup_engagements;
drop policy if exists "cleanup engagements insertable by admins" on cleanup_engagements;
drop policy if exists "cleanup engagements deletable by admins" on cleanup_engagements;
drop policy if exists "cleanup engagements readable by admin or assignee" on cleanup_engagements;
drop policy if exists "cleanup engagements updatable by admin or assignee" on cleanup_engagements;

create policy "cleanup engagements insertable by admins"
  on cleanup_engagements for insert to authenticated
  with check (current_staff_role() = 'admin');

create policy "cleanup engagements deletable by admins"
  on cleanup_engagements for delete to authenticated
  using (current_staff_role() = 'admin');

create policy "cleanup engagements readable by admin or assignee"
  on cleanup_engagements for select to authenticated
  using (
    current_staff_role() = 'admin'
    or (has_module_access('cleanup_ops') and assigned_staff_id = current_staff_id())
  );

create policy "cleanup engagements updatable by admin or assignee"
  on cleanup_engagements for update to authenticated
  using (
    current_staff_role() = 'admin'
    or (has_module_access('cleanup_ops') and assigned_staff_id = current_staff_id())
  )
  with check (
    current_staff_role() = 'admin'
    or (has_module_access('cleanup_ops') and assigned_staff_id = current_staff_id())
  );

-- ---- accounts: same rule, via the engagement ----
drop policy if exists "cleanup accounts manageable with module access" on cleanup_engagement_accounts;
drop policy if exists "cleanup accounts for admin or assignee" on cleanup_engagement_accounts;

create policy "cleanup accounts for admin or assignee"
  on cleanup_engagement_accounts for all to authenticated
  using (
    current_staff_role() = 'admin'
    or (
      has_module_access('cleanup_ops')
      and exists (
        select 1 from cleanup_engagements e
        where e.id = cleanup_engagement_accounts.engagement_id
          and e.assigned_staff_id = current_staff_id()
      )
    )
  )
  with check (
    current_staff_role() = 'admin'
    or (
      has_module_access('cleanup_ops')
      and exists (
        select 1 from cleanup_engagements e
        where e.id = cleanup_engagement_accounts.engagement_id
          and e.assigned_staff_id = current_staff_id()
      )
    )
  );

-- ---- checklist steps: admin all; staff only non-admin steps on their own years ----
drop policy if exists "cleanup checklist items manageable with module access" on cleanup_checklist_items;
drop policy if exists "cleanup checklist items for admin or assignee" on cleanup_checklist_items;

create policy "cleanup checklist items for admin or assignee"
  on cleanup_checklist_items for all to authenticated
  using (
    current_staff_role() = 'admin'
    or (
      has_module_access('cleanup_ops')
      and not admin_only
      and exists (
        select 1 from cleanup_engagements e
        where e.id = cleanup_checklist_items.engagement_id
          and e.assigned_staff_id = current_staff_id()
      )
    )
  )
  with check (
    current_staff_role() = 'admin'
    or (
      has_module_access('cleanup_ops')
      and not admin_only
      and exists (
        select 1 from cleanup_engagements e
        where e.id = cleanup_checklist_items.engagement_id
          and e.assigned_staff_id = current_staff_id()
      )
    )
  );

-- ---- views ----
create or replace view cleanup_engagement_progress with (security_invoker = on) as
select
  engagement_id,
  count(*) as total,
  count(*) filter (where is_done) as done,
  count(*) filter (where is_blocked and not is_done) as blocked,
  max(done_at) as last_activity_at
from cleanup_checklist_items
group by engagement_id;

-- Hours per engagement. security_invoker keeps the timesheet privacy rule: an
-- admin sees everyone's hours, a staff member only their own.
create or replace view cleanup_engagement_hours with (security_invoker = on) as
select
  engagement_id,
  sum(hours) as total_hours,
  count(distinct staff_id) as staff_count,
  min(entry_date) as first_worked_on,
  max(entry_date) as last_worked_on
from time_entries
where engagement_id is not null and hours > 0
group by engagement_id;
