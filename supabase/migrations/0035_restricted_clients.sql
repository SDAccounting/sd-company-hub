-- Restricted clients: a client marked `restricted` (starting with the firm's own
-- books, 1001058987 Ontario Limited) is visible to admins only. Everyone else
-- cannot see the client or anything attached to it: closes, tasks, accounts,
-- hours, remittances, cleanup work, billing.
--
-- Done with RESTRICTIVE policies, which are ANDed with every existing policy, so
-- the rules that already exist on each table keep working unchanged.

alter table clients add column if not exists restricted boolean not null default false;

-- True when the signed-in person may know this client exists.
create or replace function can_see_client(target uuid)
returns boolean
language sql
security definer
stable
as $$
  select target is null
    or exists (
      select 1 from clients c
      where c.id = target
        and (not c.restricted or current_staff_role() = 'admin')
    );
$$;

create policy "restricted clients are admin-only" on clients
  as restrictive for all to authenticated
  using (not restricted or current_staff_role() = 'admin')
  with check (not restricted or current_staff_role() = 'admin');

create policy "restricted client rows hidden" on tasks
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on client_closes
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on client_tax_accounts
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on client_financial_accounts
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on time_entries
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on cleanup_engagements
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on client_close_extra_tasks
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on client_billing
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on remit_cells
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on remit_audit_log
  as restrictive for all to authenticated using (can_see_client(client_id)) with check (can_see_client(client_id));
create policy "restricted client rows hidden" on cleanup_intake_queue
  as restrictive for all to authenticated using (can_see_client(matched_client_id)) with check (can_see_client(matched_client_id));

-- Checklist items belong to a close; the subquery runs under the caller's own
-- rules, so a hidden close hides its items too.
create policy "restricted client rows hidden" on close_checklist_items
  as restrictive for all to authenticated
  using (exists (select 1 from client_closes c where c.id = close_id))
  with check (exists (select 1 from client_closes c where c.id = close_id));

-- The firm's own books.
update clients set restricted = true where legal_name = '1001058987 Ontario Limited';
