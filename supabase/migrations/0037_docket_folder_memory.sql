-- Docket filing: file into ANY Outlook folder (Leads, client folders, anything),
-- and remember per person which folder each sender's mail goes to.

create table if not exists docket_sender_folders (
  staff_id uuid not null references staff (id) on delete cascade,
  sender text not null,            -- lower-case sender address
  folder_id text not null,
  folder_path text not null,       -- e.g. "Inbox/Leads/Acme Roofing"
  times int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (staff_id, sender)
);
alter table docket_sender_folders enable row level security;

alter table docket_suggestions
  add column if not exists suggested_folder_id text,
  add column if not exists suggested_folder_path text,
  add column if not exists filed_folder_path text;
