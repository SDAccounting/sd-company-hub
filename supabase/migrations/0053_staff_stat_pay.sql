-- Who gets calculated public holiday pay on the payroll summary.
alter table staff add column if not exists stat_pay boolean not null default true;
update staff set stat_pay = false where full_name in ('Brad Kernohan', 'Muhammad Zubair', 'Brad (Test)');
