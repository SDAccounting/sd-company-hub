-- Cleanup Ops phase 2: the money side (fees, deposits/balances, extra fees,
-- commission, payouts, staff cost rates). Admin-only in the database, not just
-- hidden in the UI: the existing staff table is readable by every signed-in
-- user, so commission rates and wage costs live in their own admin-only tables
-- instead of as columns on staff.

create type billing_type as enum ('fifty_fifty', 'upfront_100', 'custom');

-- Defaults and thresholds (default_commission_rate, target/floor margin, ...).
create table cleanup_settings (
  key text primary key,
  value jsonb not null,
  description text,
  updated_at timestamptz not null default now()
);

-- Who earns commission on cleanup years, and at what personal rate.
create table cleanup_staff_finance (
  staff_id uuid primary key references staff (id) on delete cascade,
  earns_commission boolean not null default false,
  commission_rate numeric(6, 4)
);

-- Hourly wage cost, effective-dated, for margin on each cleanup year.
create table cleanup_staff_cost_rates (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  hourly_cost numeric(8, 2) not null,
  effective_from date not null,
  note text,
  created_at timestamptz not null default now()
);

-- One billing record per engagement. net_fee = what the firm keeps after the
-- tax carve-out; commission is calculated on net_fee.
create table cleanup_engagement_billing (
  engagement_id uuid primary key references cleanup_engagements (id) on delete cascade,
  total_fee numeric(12, 2) not null default 0,
  tax_carveout numeric(12, 2) not null default 0,
  net_fee numeric(12, 2) generated always as (total_fee - tax_carveout) stored,
  billing_type billing_type not null default 'fifty_fifty',
  deposit_paid_on date,
  deposit_collected_override numeric(12, 2),
  balance_paid_on date,
  balance_collected_override numeric(12, 2),
  commission_staff_id uuid references staff (id) on delete set null,
  commission_rate numeric(6, 4),
  carveout_confirmed boolean not null default false,
  carveout_note text,
  excluded_setup_fees numeric(12, 2) not null default 0,
  updated_at timestamptz not null default now()
);

create table cleanup_extra_fees (
  id uuid primary key default gen_random_uuid(),
  engagement_id uuid not null references cleanup_engagements (id) on delete cascade,
  description text not null,
  amount numeric(12, 2) not null,
  tax_carveout numeric(12, 2) not null default 0,
  net_amount numeric(12, 2) generated always as (amount - tax_carveout) stored,
  agreed_on date,
  invoiced_on date,
  paid_on date,
  commissionable boolean not null default true,
  commission_rate numeric(6, 4),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index cleanup_extra_fees_engagement_idx on cleanup_extra_fees (engagement_id);

create table cleanup_commission_payouts (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete restrict,
  paid_on date not null,
  quarter_covered text not null,
  amount numeric(12, 2) not null,
  method_note text,
  created_at timestamptz not null default now(),
  created_by uuid references staff (id) on delete set null
);

create trigger cleanup_engagement_billing_set_updated_at
  before update on cleanup_engagement_billing
  for each row execute function set_updated_at();
create trigger cleanup_extra_fees_set_updated_at
  before update on cleanup_extra_fees
  for each row execute function set_updated_at();
create trigger cleanup_settings_set_updated_at
  before update on cleanup_settings
  for each row execute function set_updated_at();

alter table cleanup_settings enable row level security;
alter table cleanup_staff_finance enable row level security;
alter table cleanup_staff_cost_rates enable row level security;
alter table cleanup_engagement_billing enable row level security;
alter table cleanup_extra_fees enable row level security;
alter table cleanup_commission_payouts enable row level security;

create policy "cleanup settings admin only"
  on cleanup_settings for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');
create policy "cleanup staff finance admin only"
  on cleanup_staff_finance for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');
create policy "cleanup cost rates admin only"
  on cleanup_staff_cost_rates for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');
create policy "cleanup billing admin only"
  on cleanup_engagement_billing for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');
create policy "cleanup extra fees admin only"
  on cleanup_extra_fees for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');
create policy "cleanup payouts admin only"
  on cleanup_commission_payouts for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');

insert into cleanup_settings (key, value, description) values
  ('default_commission_rate', '0.05', 'Commission rate used when neither the engagement nor the staff member overrides it'),
  ('target_margin_pct', '0.5', 'Target gross margin on a cleanup year: (net fee less labour cost) / net fee'),
  ('margin_floor_pct', '0.35', 'Margin below this is flagged as underpriced; between this and target reads as thin'),
  ('default_hourly_cost', '30', 'Hourly cost for a staff member with no rate on file'),
  ('overhead_uplift_pct', '0', 'Loading applied to every wage rate to approximate burdened cost')
on conflict (key) do nothing;
