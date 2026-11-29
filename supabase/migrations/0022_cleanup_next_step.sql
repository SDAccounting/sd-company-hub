-- The next step to work on for each cleanup year: the first step not yet done,
-- in phase order ("1. Intake", "2. Opening Balances", ...) then step order.
-- security_invoker keeps the access rules (staff only see their own years and
-- never admin-only steps).

create or replace view cleanup_engagement_next_step with (security_invoker = on) as
select distinct on (engagement_id)
  engagement_id,
  phase,
  title,
  is_blocked,
  note,
  account_id
from cleanup_checklist_items
where not is_done
order by
  engagement_id,
  coalesce(nullif(substring(phase from '^\s*(\d+)'), '')::int, 999),
  sort_order;
