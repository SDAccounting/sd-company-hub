-- Docket filing queue: every email in a person's Inbox (any age) is brought in and given a
-- suggested folder, so the whole Inbox can be filed, not just the emails that become tasks.
-- Suggestions come from (1) where that person already files that sender, (2) the Hub client the
-- email is about, (3) Claude matching the email to the person's existing folders.

create table if not exists docket_file_queue (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  msg_key text not null,                       -- Microsoft message id
  from_name text,
  from_email text,
  subject text,
  preview text,
  received_at timestamptz,
  web_link text,
  suggested_folder_id text,                    -- null when the folder doesn't exist yet (client folder to create)
  suggested_folder_path text,
  suggested_client_id uuid references clients (id) on delete set null,
  reason text check (reason in ('sender', 'client', 'ai')),
  status text not null default 'pending' check (status in ('pending', 'filed', 'skipped')),
  filed_path text,
  filed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (staff_id, msg_key)
);
create index if not exists docket_file_queue_pending_idx on docket_file_queue (staff_id, received_at desc) where status = 'pending';

alter table docket_file_queue enable row level security;
create policy "file queue readable by owner" on docket_file_queue for select to authenticated using (staff_id = current_staff_id());
create policy "file queue updatable by owner" on docket_file_queue for update to authenticated
  using (staff_id = current_staff_id()) with check (staff_id = current_staff_id());
create policy "file queue deletable by owner" on docket_file_queue for delete to authenticated using (staff_id = current_staff_id());

-- Scan bookkeeping: how far through the Inbox (by received time) has been brought in, and the
-- optional "file automatically from senders I've filed twice before" switch.
alter table docket_ms_connections
  add column if not exists file_newest_at timestamptz,
  add column if not exists file_oldest_at timestamptz,
  add column if not exists file_backlog_done boolean not null default false,
  add column if not exists auto_file boolean not null default false;
