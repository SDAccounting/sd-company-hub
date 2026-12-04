-- Expected hours per person, so the timesheet report can flag light or missing
-- days. weekly_hours is spread over the working days (1 = Monday ... 7 = Sunday).
-- Stat holidays are left out of what's expected.

alter table staff
  add column if not exists weekly_hours numeric(5, 2) not null default 40,
  add column if not exists workdays smallint[] not null default '{1,2,3,4,5}';

-- Janice doesn't work Fridays.
update staff set workdays = '{1,2,3,4}' where full_name = 'Janice';

-- A category for vacation and other time off, so a day off counts as accounted for.
insert into timesheet_categories (name) values ('Time off') on conflict (name) do nothing;
