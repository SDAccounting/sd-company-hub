-- How often each task recurs. A close is built monthly, so:
--   monthly   -> every close
--   quarterly -> only the months listed in only_months (e.g. {3,6,9,12})
--   annually  -> only the month(s) listed in only_months
--   weekly / biweekly -> one step per occurrence inside the month, counted
--                        from anchor_date (e.g. a payroll run date)
--   one_off   -> once: in the close for once_month, or if that is null, in the
--                next close started (the task then switches itself off)
-- Applies to both the master template and each client's standing tasks.

alter table client_close_extra_tasks
  add column frequency text not null default 'monthly'
    check (frequency in ('monthly','biweekly','weekly','quarterly','annually','one_off')),
  add column anchor_date date,
  add column once_month date;

alter table close_checklist_template_items
  add column frequency text not null default 'monthly'
    check (frequency in ('monthly','biweekly','weekly','quarterly','annually','one_off')),
  add column only_months integer[],
  add column anchor_date date,
  add column once_month date;

-- The quarter-end tasks seeded earlier become "quarterly".
update client_close_extra_tasks set frequency = 'quarterly' where only_months = '{3,6,9,12}';
