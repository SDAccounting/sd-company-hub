-- Sub-step checklists on close tasks (like Double's task checklists) and the three Double sections
-- that sit beside the month-end close.
--  * template / standing tasks keep their steps as a list of text: ["Step one", "Step two"]
--  * a month's live task keeps each step with its own tick: [{"text":"Step one","done":false}]

alter table close_checklist_template_items add column if not exists checklist jsonb;
alter table client_close_extra_tasks add column if not exists checklist jsonb;
alter table close_checklist_items add column if not exists checklist jsonb;

insert into close_categories (name, sort_order, sort_start, due_basis) values
  ('Weekly Bookkeeping', 82, 910, 'close'),
  ('Tax Prep & Payment', 84, 920, 'close'),
  ('General', 86, 930, 'close')
on conflict (name) do nothing;
