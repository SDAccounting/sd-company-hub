-- Phase 1 of bringing Cleanup Ops into the Hub: the tracker itself
-- (engagements, accounts, checklists, templates) plus an engagement_id on
-- time_entries so cleanup hours entered in the tracker ARE timesheet hours.
-- Billing / commission / Ignition intake arrive in later phases.
--
-- Access: everything here is gated by the `cleanup_ops` module -- admins, or
-- staff granted it in Settings -> Access (same rule the sidebar uses), now
-- enforced in the database too.

create or replace function has_module_access(module text)
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1
    from staff s
    where s.auth_user_id = auth.uid()
      and s.active
      and (
        s.role = 'admin'
        or exists (select 1 from module_access m where m.staff_id = s.id and m.module_key = module)
      )
  );
$$;

alter table clients add column ignition_client_slug text;

create type engagement_status as enum
  ('not_started', 'in_progress', 'waiting_on_client', 'on_hold', 'complete');

create type cleanup_account_kind as enum
  ('bank', 'credit_card', 'loan', 'line_of_credit', 'hst', 'payroll', 'wsib', 'corporate_tax');

create table cleanup_checklist_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table cleanup_checklist_template_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references cleanup_checklist_templates (id) on delete cascade,
  phase text not null,
  title text not null,
  sort_order integer not null default 0,
  admin_only boolean not null default false
);

-- The steps stamped onto each account of a given kind when an engagement's
-- accounts are set up (e.g. every bank account gets the same reconcile steps).
create table cleanup_account_task_specs (
  id uuid primary key default gen_random_uuid(),
  kind cleanup_account_kind not null,
  phase text not null,
  title text not null,
  sort_order integer not null default 0
);

create table cleanup_engagements (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients (id) on delete restrict,
  period_label text not null,
  scope_label text not null default '',
  period_start date,
  period_end date,
  sort_order integer not null default 0,
  assigned_staff_id uuid references staff (id) on delete set null,
  status engagement_status not null default 'not_started',
  work_started_on date,
  work_completed_on date,
  notes text,
  ignition_proposal_slug text,
  ignition_proposal_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index cleanup_engagements_client_id_idx on cleanup_engagements (client_id);
create index cleanup_engagements_status_idx on cleanup_engagements (status);

create table cleanup_engagement_accounts (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references cleanup_engagements (id) on delete cascade,
  kind cleanup_account_kind not null,
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index cleanup_engagement_accounts_engagement_idx on cleanup_engagement_accounts (engagement_id);

create table cleanup_checklist_items (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references cleanup_engagements (id) on delete cascade,
  account_id uuid references cleanup_engagement_accounts (id) on delete cascade,
  phase text not null,
  title text not null,
  sort_order integer not null default 0,
  admin_only boolean not null default false,
  is_done boolean not null default false,
  is_blocked boolean not null default false,
  done_at timestamptz,
  done_by uuid references staff (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index cleanup_checklist_items_engagement_idx on cleanup_checklist_items (engagement_id);

create trigger cleanup_engagements_set_updated_at
  before update on cleanup_engagements
  for each row execute function set_updated_at();
create trigger cleanup_engagement_accounts_set_updated_at
  before update on cleanup_engagement_accounts
  for each row execute function set_updated_at();
create trigger cleanup_checklist_items_set_updated_at
  before update on cleanup_checklist_items
  for each row execute function set_updated_at();

-- Per-engagement step counts for the list page (aggregated in the DB so we
-- never run into the 1,000-row API cap). security_invoker keeps RLS in force,
-- so staff only count the steps they're allowed to see.
create view cleanup_engagement_progress with (security_invoker = on) as
select
  engagement_id,
  count(*) as total,
  count(*) filter (where is_done) as done,
  count(*) filter (where is_blocked and not is_done) as blocked
from cleanup_checklist_items
group by engagement_id;

-- Cleanup hours are ordinary timesheet entries tagged with the engagement.
alter table time_entries
  add column engagement_id uuid references cleanup_engagements (id) on delete set null;
create index time_entries_engagement_id_idx on time_entries (engagement_id);

insert into timesheet_categories (name) values ('Cleanup') on conflict (name) do nothing;

alter table cleanup_checklist_templates enable row level security;
alter table cleanup_checklist_template_items enable row level security;
alter table cleanup_account_task_specs enable row level security;
alter table cleanup_engagements enable row level security;
alter table cleanup_engagement_accounts enable row level security;
alter table cleanup_checklist_items enable row level security;

create policy "cleanup templates readable with module access"
  on cleanup_checklist_templates for select to authenticated
  using (has_module_access('cleanup_ops'));
create policy "cleanup templates manageable by admins"
  on cleanup_checklist_templates for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');

create policy "cleanup template items readable with module access"
  on cleanup_checklist_template_items for select to authenticated
  using (has_module_access('cleanup_ops') and (not admin_only or current_staff_role() = 'admin'));
create policy "cleanup template items manageable by admins"
  on cleanup_checklist_template_items for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');

create policy "cleanup task specs readable with module access"
  on cleanup_account_task_specs for select to authenticated
  using (has_module_access('cleanup_ops'));
create policy "cleanup task specs manageable by admins"
  on cleanup_account_task_specs for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');

create policy "cleanup engagements manageable with module access"
  on cleanup_engagements for all to authenticated
  using (has_module_access('cleanup_ops')) with check (has_module_access('cleanup_ops'));

create policy "cleanup accounts manageable with module access"
  on cleanup_engagement_accounts for all to authenticated
  using (has_module_access('cleanup_ops')) with check (has_module_access('cleanup_ops'));

-- Admin-only steps (e.g. billing/commission reminders) stay hidden from
-- non-admin staff, same as in the old Cleanup Ops app.
create policy "cleanup checklist items manageable with module access"
  on cleanup_checklist_items for all to authenticated
  using (has_module_access('cleanup_ops') and (not admin_only or current_staff_role() = 'admin'))
  with check (has_module_access('cleanup_ops') and (not admin_only or current_staff_role() = 'admin'));
