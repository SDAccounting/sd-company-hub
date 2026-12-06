-- Close Tracker, Double-style scheduling + Docket link:
--   * a task can be assigned to a specific person (instead of just "Preparer" / "Reviewer")
--   * a task can be due on a set day of the month (e.g. the 15th) as well as relative to the
--     statement / categorize-by / close-by dates
--   * emails can be attached to a close task from the Docket
-- The Docket's daily list reads the close items assigned to each person straight from here.

alter table close_checklist_template_items
  add column if not exists assignee_staff_id uuid references staff (id) on delete set null,
  add column if not exists due_day integer check (due_day between 1 and 31);
alter table client_close_extra_tasks
  add column if not exists assignee_staff_id uuid references staff (id) on delete set null,
  add column if not exists due_day integer check (due_day between 1 and 31);
alter table close_checklist_items
  add column if not exists assignee_staff_id uuid references staff (id) on delete set null;

-- due_basis gains "fixed_day" (use due_day).
alter table close_checklist_template_items drop constraint if exists close_checklist_template_items_due_basis_check;
alter table close_checklist_template_items
  add constraint close_checklist_template_items_due_basis_check check (due_basis in ('statement', 'categorize', 'close', 'fixed_day'));
alter table client_close_extra_tasks drop constraint if exists client_close_extra_tasks_due_basis_check;
alter table client_close_extra_tasks
  add constraint client_close_extra_tasks_due_basis_check check (due_basis in ('statement', 'categorize', 'close', 'fixed_day'));

create index if not exists close_checklist_items_assignee_idx on close_checklist_items (assignee_staff_id) where not is_done;
create index if not exists close_checklist_items_due_idx on close_checklist_items (due_date) where not is_done;

-- Emails attached to a close task (from the Docket). web_link only opens in the mailbox it
-- belongs to, so the person who attached it is kept alongside it.
create table if not exists close_item_emails (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references close_checklist_items (id) on delete cascade,
  attached_by uuid references staff (id) on delete set null,
  subject text,
  from_name text,
  from_email text,
  web_link text,
  received_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists close_item_emails_item_idx on close_item_emails (item_id);

alter table close_item_emails enable row level security;
-- The subquery runs under the caller's own rules, so a restricted client's items stay hidden.
create policy "close item emails readable with the item" on close_item_emails
  for select to authenticated using (exists (select 1 from close_checklist_items i where i.id = item_id));
create policy "close item emails addable with the item" on close_item_emails
  for insert to authenticated with check (attached_by = current_staff_id() and exists (select 1 from close_checklist_items i where i.id = item_id));
create policy "close item emails removable by who attached or admin" on close_item_emails
  for delete to authenticated using (attached_by = current_staff_id() or current_staff_role() = 'admin');
