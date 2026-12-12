-- Month-end auto-ticks and the dashboard box locks only for clients whose Close Tracker has been fully imported.
alter table clients add column if not exists auto_month_end boolean not null default false;
