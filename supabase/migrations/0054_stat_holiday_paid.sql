-- Whether the payroll summary calculates pay for a holiday. Boxing Day 2026 (a Saturday) is not paid in that pay period.
alter table stat_holidays add column if not exists paid boolean not null default true;
update stat_holidays set paid = false where holiday_date = '2026-12-26';
