-- How many days ahead a task counts as "due soon", per category (default one week).
alter table close_categories add column if not exists soon_days int not null default 7;
update close_categories set soon_days = 14 where name in ('Tax Prep & Payment', 'Payroll');
