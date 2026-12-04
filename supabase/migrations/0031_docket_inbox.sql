-- Docket inbox: each person can connect their own Outlook (Microsoft Graph,
-- read-only). A daily scan suggests which emails are waiting on them; they
-- accept a suggestion as a task or dismiss it.

-- Server-only: holds each person's (encrypted) Microsoft refresh token. RLS is
-- on with no policies, so nothing but the server's service key can read it.
create table docket_ms_connections (
  staff_id uuid primary key references staff (id) on delete cascade,
  ms_email text,
  refresh_token_enc text not null,
  connected_at timestamptz not null default now(),
  last_scan_at timestamptz,
  last_error text
);
alter table docket_ms_connections enable row level security;

create table docket_suggestions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  msg_key text not null, -- the Microsoft message id, so the same email is never suggested twice
  from_name text,
  from_email text,
  subject text,
  preview text,
  received_at timestamptz,
  web_link text,
  suggested_text text not null,
  suggested_bucket text not null default 'week' check (suggested_bucket in ('today', 'week', 'future')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (staff_id, msg_key)
);

create index docket_suggestions_pending_idx on docket_suggestions (staff_id) where status = 'pending';

alter table docket_suggestions enable row level security;

-- You see and act on only your own suggestions. New ones are written by the
-- server (service key), never from the browser.
create policy "suggestions readable by owner" on docket_suggestions
  for select to authenticated using (staff_id = current_staff_id());
create policy "suggestions updatable by owner" on docket_suggestions
  for update to authenticated
  using (staff_id = current_staff_id()) with check (staff_id = current_staff_id());
create policy "suggestions deletable by owner" on docket_suggestions
  for delete to authenticated using (staff_id = current_staff_id());
