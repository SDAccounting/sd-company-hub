-- Past employees have no login. Allow staff rows without an auth user so
-- historical timesheet entries (imported from the 2026 QBO hours master) can
-- belong to people who have left. UNIQUE(auth_user_id) still allows many NULLs.
alter table public.staff alter column auth_user_id drop not null;
