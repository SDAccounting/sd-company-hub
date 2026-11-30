-- A category for non-client admin time, so cleanup staff can log it from inside
-- Cleanup Ops. Entries use this category with no client ("Internal / Admin"
-- on the timesheet and reports).
insert into timesheet_categories (name) values ('Admin') on conflict (name) do nothing;
