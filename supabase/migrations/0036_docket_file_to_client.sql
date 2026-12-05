-- Docket: file emails into per-client Outlook folders (Inbox > Clients > <client>).
-- The scan suggests a client; the person confirms with one click; confirmed
-- sender -> client matches are remembered so the next suggestion is better.

alter table docket_suggestions
  add column if not exists suggested_client_id uuid references clients (id) on delete set null,
  add column if not exists filed_client_id uuid references clients (id) on delete set null,
  add column if not exists filed_at timestamptz;

-- Server-only (service key): what each sender address / domain has been filed under.
create table if not exists docket_sender_client_map (
  sender text primary key,           -- full address, or "@domain.com"
  client_id uuid not null references clients (id) on delete cascade,
  times int not null default 1,
  updated_at timestamptz not null default now()
);
alter table docket_sender_client_map enable row level security;

-- Server-only: each person's Outlook folder id per client (so folders are made once).
create table if not exists docket_client_folders (
  staff_id uuid not null references staff (id) on delete cascade,
  client_id uuid not null references clients (id) on delete cascade,
  folder_id text not null,
  primary key (staff_id, client_id)
);
alter table docket_client_folders enable row level security;
