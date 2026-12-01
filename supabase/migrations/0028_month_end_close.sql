-- Month-end close checkbox on the remittance tracker (carried over from the old
-- dashboard until the Close Tracker takes over). Each client closes monthly,
-- quarterly, annually or not at all. The closes themselves are remit_cells rows
-- with field_type 'monthend', dated with the close date.

alter table clients
  add column if not exists month_end_freq text not null default 'none'
    check (month_end_freq in ('none', 'monthly', 'quarterly', 'annual')),
  add column if not exists month_end_anchor smallint not null default 0
    check (month_end_anchor between 0 and 2),
  add column if not exists month_end_annual_month text;
