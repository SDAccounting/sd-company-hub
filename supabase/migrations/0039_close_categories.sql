-- Month-end close categories (what Double calls sections), now editable.
-- A task's "phase" is the name of its category. Categories decide the order the
-- checklist is grouped in and the default due date for tasks placed in them.
--
-- Payee/Entity Review is dropped (not used): its tasks are removed from the master
-- checklist and from closes that haven't finished them.
-- New categories: Payroll, Tax & Filings (the standing tasks that were all landing in
-- "Additional Items").

create table if not exists close_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort_order integer not null,
  sort_start integer not null default 900,   -- where a first task in this category starts in item order
  due_basis text check (due_basis in ('statement', 'categorize', 'close')),
  created_at timestamptz not null default now()
);

alter table close_categories enable row level security;
create policy "close categories readable by authenticated staff" on close_categories
  for select to authenticated using (true);
create policy "close categories managed by admins and managers" on close_categories
  for all to authenticated
  using (current_staff_role() in ('admin', 'manager'))
  with check (current_staff_role() in ('admin', 'manager'));

insert into close_categories (name, sort_order, sort_start, due_basis) values
  ('Intake', 10, 30, 'statement'),
  ('Pre-Close', 20, 110, 'categorize'),
  ('Transaction Review', 30, 210, 'categorize'),
  ('Account Reconciliation', 40, 490, 'close'),
  ('Payroll', 50, 900, 'close'),
  ('Tax & Filings', 60, 900, 'close'),
  ('Final Review', 70, 650, 'close'),
  ('Wrap-up', 80, 710, 'close'),
  ('Additional Items', 90, 900, 'close')
on conflict (name) do nothing;

-- Remove Payee/Entity Review.
delete from close_checklist_template_items where phase = 'Payee/Entity Review';
delete from client_close_extra_tasks where phase = 'Payee/Entity Review';
delete from close_checklist_items where phase = 'Payee/Entity Review' and not is_done;
