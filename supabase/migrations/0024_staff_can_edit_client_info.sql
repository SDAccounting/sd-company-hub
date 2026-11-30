-- Front-line staff couldn't save client info: the original rules limited all
-- writes on clients and their tax/financial accounts to admins and managers,
-- and a blocked update fails silently (no error, zero rows changed).
--
-- Any signed-in staff member may now add and edit client details and accounts.
-- Deleting stays with admins and managers. Billing rates (client_billing) are
-- untouched and remain admin/manager only.

drop policy if exists "clients manageable by admins and managers" on clients;
create policy "clients editable by staff" on clients
  for insert to authenticated with check (current_staff_role() is not null);
create policy "clients updatable by staff" on clients
  for update to authenticated
  using (current_staff_role() is not null) with check (current_staff_role() is not null);
create policy "clients deletable by admins and managers" on clients
  for delete to authenticated using (current_staff_role() in ('admin', 'manager'));

drop policy if exists "client tax accounts manageable by admins and managers" on client_tax_accounts;
create policy "client tax accounts editable by staff" on client_tax_accounts
  for insert to authenticated with check (current_staff_role() is not null);
create policy "client tax accounts updatable by staff" on client_tax_accounts
  for update to authenticated
  using (current_staff_role() is not null) with check (current_staff_role() is not null);
create policy "client tax accounts deletable by staff" on client_tax_accounts
  for delete to authenticated using (current_staff_role() is not null);

drop policy if exists "client financial accounts manageable by admins and managers" on client_financial_accounts;
create policy "client financial accounts editable by staff" on client_financial_accounts
  for insert to authenticated with check (current_staff_role() is not null);
create policy "client financial accounts updatable by staff" on client_financial_accounts
  for update to authenticated
  using (current_staff_role() is not null) with check (current_staff_role() is not null);
create policy "client financial accounts deletable by staff" on client_financial_accounts
  for delete to authenticated using (current_staff_role() is not null);
