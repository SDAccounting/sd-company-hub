-- Remittance tracker, phase 1: the schedules and the tracking history from the
-- standalone SD Remittance Dashboard.
--
-- Schedules live in client_tax_accounts (one row per client per tax type, with
-- its due months and We Pay). The dashboard's ETD is the Hub's payroll_remittance.
-- This adds the types the Hub didn't have, a "we file it" flag, and the owner /
-- contact / notes the dashboard kept per client.

alter type tax_type add value if not exists 'etd_b';        -- ETD, 25th-of-the-month payer
alter type tax_type add value if not exists 'pst';          -- PST / QST
alter type tax_type add value if not exists 'year_end';
alter type tax_type add value if not exists 't4';
alter type tax_type add value if not exists 't4a';
alter type tax_type add value if not exists 't5';
alter type tax_type add value if not exists 't5018';

alter table client_tax_accounts
  add column if not exists we_file boolean not null default true; -- false = the client files it themselves

alter table clients
  add column if not exists remit_owner_staff_id uuid references staff (id) on delete set null,
  add column if not exists remit_contact_first text,
  add column if not exists remit_notes text;

-- One row per client, per year, per month, per remittance type.
create table if not exists remit_cells (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients (id) on delete cascade,
  year integer not null,
  month text not null check (month in ('Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec')),
  field_type text not null, -- dashboard key: hst, hst_inst, pst, wsib, etd, etd_b, eht, qpp, corp, ye, t4, t4a, t5, t5018
  prereview_staff_id uuid references staff (id) on delete set null,
  filed_date date,
  filed_staff_id uuid references staff (id) on delete set null,
  paid_date date,
  paid_staff_id uuid references staff (id) on delete set null,
  notified_date date,
  notified_staff_id uuid references staff (id) on delete set null,
  reviewed_date date,
  reviewed_staff_id uuid references staff (id) on delete set null,
  nil_confirmed boolean not null default false,
  nil_date date,
  nil_conf_num text,
  nil_staff_id uuid references staff (id) on delete set null,
  amount numeric(12, 2),
  note text,
  review_email_sent boolean not null default false,
  approval_email_sent boolean not null default false,
  filed_proof text,
  updated_at timestamptz not null default now(),
  unique (client_id, year, month, field_type)
);

create index if not exists remit_cells_client_idx on remit_cells (client_id);
create index if not exists remit_cells_period_idx on remit_cells (year, month);

create table if not exists remit_audit_log (
  id bigint generated always as identity primary key,
  legacy_id bigint unique, -- id in the old dashboard's audit_log, so re-imports don't duplicate
  ts timestamptz not null default now(),
  staff_id uuid references staff (id) on delete set null,
  staff_name text, -- as typed in the old dashboard, kept in case it didn't match a Hub login
  action text not null,
  client_id uuid references clients (id) on delete set null,
  client_name text,
  month text,
  field_type text,
  detail text
);

create index if not exists remit_audit_log_ts_idx on remit_audit_log (ts desc);

-- Who reviews and who gives final approval for each staff member's work.
create table if not exists remit_partners (
  staff_id uuid primary key references staff (id) on delete cascade,
  reviewer_staff_id uuid references staff (id) on delete set null,
  final_approver_staff_id uuid references staff (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table remit_cells enable row level security;
alter table remit_audit_log enable row level security;
alter table remit_partners enable row level security;

create policy "remit cells for staff" on remit_cells
  for all to authenticated
  using (current_staff_role() is not null) with check (current_staff_role() is not null);

create policy "remit audit readable by staff" on remit_audit_log
  for select to authenticated using (current_staff_role() is not null);
create policy "remit audit written by staff" on remit_audit_log
  for insert to authenticated with check (current_staff_role() is not null);

create policy "remit partners readable by staff" on remit_partners
  for select to authenticated using (current_staff_role() is not null);
create policy "remit partners managed by admins" on remit_partners
  for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');
