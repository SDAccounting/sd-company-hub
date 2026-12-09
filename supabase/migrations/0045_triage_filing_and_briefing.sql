-- Inbox triage, part 2: auto-file handled email, and a morning briefing email.

alter table docket_triage_settings
  add column if not exists file_sent boolean not null default false,        -- file Needs Me / Delegate emails once the reply or forward has been sent
  add column if not exists briefing_email boolean not null default false,   -- email a morning briefing
  add column if not exists last_briefing_at timestamptz;

-- What the briefing and the "file once sent" check need to know about each handled email.
alter table docket_triage_seen
  add column if not exists from_name text,
  add column if not exists subject text,
  add column if not exists web_link text,
  add column if not exists conversation_id text,
  add column if not exists received_at timestamptz,
  add column if not exists task text,
  add column if not exists deadline text,
  add column if not exists unsure boolean not null default false,
  add column if not exists filed_at timestamptz,
  add column if not exists filed_path text;

create index if not exists docket_triage_seen_open_idx on docket_triage_seen (staff_id) where filed_at is null;
