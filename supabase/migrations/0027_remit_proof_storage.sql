-- Cells the old dashboard's bulk backlog clear closed out ("Auto-Cleared"): no
-- real person did the work or approved it, but they count as complete.
alter table remit_cells add column if not exists auto_cleared boolean not null default false;

-- Private storage for proof-of-filing documents on the remittance tracker.
insert into storage.buckets (id, name, public)
values ('filing-proofs', 'filing-proofs', false)
on conflict (id) do nothing;

create policy "filing proofs readable by staff" on storage.objects
  for select to authenticated
  using (bucket_id = 'filing-proofs' and current_staff_role() is not null);

create policy "filing proofs uploadable by staff" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'filing-proofs' and current_staff_role() is not null);
