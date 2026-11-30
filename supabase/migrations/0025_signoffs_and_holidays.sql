-- 1. Biweekly sign-off: staff confirm their hours for a pay period. Once signed,
--    that person's entries in the period can't change until an admin reopens it
--    (deletes the sign-off). Hours are then entered into Wagepoint from the Hub.
-- 2. Statutory holidays (Ontario), blocked on the timesheet.

create table timesheet_signoffs (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  total_hours numeric(6, 2) not null default 0,
  signed_at timestamptz not null default now(),
  unique (staff_id, period_start)
);

alter table timesheet_signoffs enable row level security;

create policy "signoffs readable by owner, admins and managers"
  on timesheet_signoffs for select to authenticated
  using (staff_id = current_staff_id() or current_staff_role() in ('admin', 'manager'));

create policy "staff sign off their own hours"
  on timesheet_signoffs for insert to authenticated
  with check (staff_id = current_staff_id());

create policy "admins reopen sign-offs"
  on timesheet_signoffs for delete to authenticated
  using (current_staff_role() = 'admin');

create or replace function enforce_timesheet_lock()
returns trigger
language plpgsql
security definer
as $$
declare
  owner uuid := coalesce(new.staff_id, old.staff_id);
begin
  if tg_op in ('UPDATE', 'DELETE') then
    if exists (select 1 from timesheet_locks where old.entry_date between period_start and period_end) then
      raise exception 'That pay period is locked. Ask an admin to unlock it before changing these hours.';
    end if;
    if exists (select 1 from timesheet_signoffs s where s.staff_id = owner and old.entry_date between s.period_start and s.period_end) then
      raise exception 'You''ve signed off on that pay period, so these hours are locked. Ask an admin to reopen it.';
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') then
    if exists (select 1 from timesheet_locks where new.entry_date between period_start and period_end) then
      raise exception 'That pay period is locked. Ask an admin to unlock it before changing these hours.';
    end if;
    if exists (select 1 from timesheet_signoffs s where s.staff_id = owner and new.entry_date between s.period_start and s.period_end) then
      raise exception 'You''ve signed off on that pay period, so these hours are locked. Ask an admin to reopen it.';
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create table stat_holidays (
  holiday_date date primary key,
  name text not null
);

alter table stat_holidays enable row level security;

create policy "holidays readable by authenticated staff"
  on stat_holidays for select to authenticated using (true);

create policy "holidays manageable by admins"
  on stat_holidays for all to authenticated
  using (current_staff_role() = 'admin')
  with check (current_staff_role() = 'admin');

-- Ontario statutory holidays. Edit under Settings -> Stat holidays.
insert into stat_holidays (holiday_date, name) values
  ('2026-01-01', 'New Year''s Day'),
  ('2026-02-16', 'Family Day'),
  ('2026-04-03', 'Good Friday'),
  ('2026-05-18', 'Victoria Day'),
  ('2026-07-01', 'Canada Day'),
  ('2026-09-07', 'Labour Day'),
  ('2026-10-12', 'Thanksgiving'),
  ('2026-12-25', 'Christmas Day'),
  ('2026-12-26', 'Boxing Day'),
  ('2027-01-01', 'New Year''s Day'),
  ('2027-02-15', 'Family Day'),
  ('2027-03-26', 'Good Friday'),
  ('2027-05-24', 'Victoria Day'),
  ('2027-07-01', 'Canada Day'),
  ('2027-09-06', 'Labour Day'),
  ('2027-10-11', 'Thanksgiving'),
  ('2027-12-25', 'Christmas Day'),
  ('2027-12-26', 'Boxing Day'),
  ('2028-01-01', 'New Year''s Day'),
  ('2028-02-21', 'Family Day'),
  ('2028-04-14', 'Good Friday'),
  ('2028-05-22', 'Victoria Day'),
  ('2028-07-01', 'Canada Day'),
  ('2028-09-04', 'Labour Day'),
  ('2028-10-09', 'Thanksgiving'),
  ('2028-12-25', 'Christmas Day'),
  ('2028-12-26', 'Boxing Day')
on conflict (holiday_date) do nothing;
