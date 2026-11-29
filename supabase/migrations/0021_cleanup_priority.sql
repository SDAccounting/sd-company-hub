-- Priority order of open cleanup years, per assigned team member (1 = do first).
-- Set by dragging cards on Cleanup Ops -> Priorities; unassigned and finished
-- years have no priority.

alter table cleanup_engagements add column if not exists priority integer;

create index if not exists cleanup_engagements_priority_idx
  on cleanup_engagements (assigned_staff_id, priority)
  where status <> 'complete';

-- Start every currently open, assigned year in the order it already appears.
update cleanup_engagements e
set priority = ranked.rn
from (
  select id, row_number() over (partition by assigned_staff_id order by sort_order, created_at) as rn
  from cleanup_engagements
  where status <> 'complete' and assigned_staff_id is not null
) ranked
where e.id = ranked.id and e.priority is null;
