-- Each live close task remembers the standing task it came from, so its repeat schedule
-- can be edited right on the close page (applied to every future month).

alter table close_checklist_items
  add column if not exists source_extra_id uuid references client_close_extra_tasks (id) on delete set null,
  add column if not exists source_template_item_id uuid references close_checklist_template_items (id) on delete set null;

create index if not exists close_checklist_items_source_extra_idx on close_checklist_items (source_extra_id);

-- Best-effort link for closes that already exist: same client, same category, same name
-- (weekly steps carry a date after the name, e.g. "Payroll (Dec 8)").
update close_checklist_items i
set source_extra_id = e.id
from client_closes c, client_close_extra_tasks e
where i.close_id = c.id
  and i.source_extra_id is null
  and e.client_id = c.client_id
  and e.phase = i.phase
  and e.active
  and (i.title = e.title or i.title like e.title || ' (%)');
