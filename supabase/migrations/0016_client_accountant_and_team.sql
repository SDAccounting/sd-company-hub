-- The client's own (outside) accountant, and who at S&D prepares and reviews
-- their work.
--
-- accountant_*: the accountant/bookkeeper the CLIENT already has (firm, name,
--   phone, email), from the "Accountant ..." lines of the master workbook.
-- preparer / reviewer: the names from the client import list. *_name keeps the
--   name as written (staff who aren't in the Hub yet still show); *_staff_id is
--   filled when that person has a Hub login, and a new close copies it into the
--   close's Preparer / Reviewer.

alter table clients
  add column accountant_firm text,
  add column accountant_name text,
  add column accountant_phone text,
  add column accountant_email text,
  add column preparer_name text,
  add column reviewer_name text,
  add column preparer_staff_id uuid references staff (id) on delete set null,
  add column reviewer_staff_id uuid references staff (id) on delete set null;

-- ---- how much work we do for the client ----
-- monthly: gets the full monthly close. year_end_only: we only prepare and
-- review their year-end, so their close is a short checklist in the month their
-- year ends instead of the monthly one.
alter table clients
  add column service_level text not null default 'monthly'
    check (service_level in ('monthly', 'year_end_only'));

-- ---- billing rate: visible to admins and managers only ----
-- Moved out of clients (which every staff member can read) into its own table.
create table client_billing (
  client_id uuid primary key references clients (id) on delete cascade,
  billing_rate numeric,
  billing_frequency text,
  updated_at timestamptz not null default now()
);

alter table client_billing enable row level security;

create policy "client billing readable by admins and managers"
  on client_billing for select to authenticated
  using (current_staff_role() in ('admin', 'manager'));
create policy "client billing manageable by admins and managers"
  on client_billing for all to authenticated
  using (current_staff_role() in ('admin', 'manager'))
  with check (current_staff_role() in ('admin', 'manager'));

insert into client_billing (client_id, billing_rate, billing_frequency)
select id, billing_rate, billing_frequency
from clients
where billing_rate is not null or billing_frequency is not null;

alter table clients
  drop column billing_rate,
  drop column billing_frequency;
