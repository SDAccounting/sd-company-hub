-- Per client, categories marked "not relevant" (e.g. Weekly Bookkeeping for a monthly client).
create table if not exists client_category_skips (
  client_id uuid not null references clients (id) on delete cascade,
  category text not null,
  created_at timestamptz not null default now(),
  primary key (client_id, category)
);
alter table client_category_skips enable row level security;
create policy "category skips readable by authenticated staff" on client_category_skips for select to authenticated using (true);
create policy "category skips manageable by authenticated staff" on client_category_skips for all to authenticated using (true) with check (true);
