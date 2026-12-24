-- Boxing Day 2026 is taken on Monday Dec 28, so its pay falls in that pay period.
insert into stat_holidays (holiday_date, name)
select '2026-12-28', 'Boxing Day (day off)'
where not exists (select 1 from stat_holidays where holiday_date = '2026-12-28');
