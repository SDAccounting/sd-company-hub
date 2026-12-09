-- Timesheet-only sub-clients: Christmas Decor and NiteTime Decor stay one client everywhere
-- (tax remittances, SOPs, close) but get their own lines on the timesheet.
alter table clients add column if not exists timesheet_split_of uuid references clients (id) on delete cascade;

insert into clients (legal_name, display_name, status, timesheet_split_of)
select 'Elm Lane', v.name, 'archived', p.id
from clients p
cross join (values ('Christmas Decor'), ('NiteTime Decor')) as v(name)
where p.display_name = 'Christmas Decor/NiteTime Decor'
  and not exists (select 1 from clients c where c.timesheet_split_of = p.id and c.display_name = v.name);
