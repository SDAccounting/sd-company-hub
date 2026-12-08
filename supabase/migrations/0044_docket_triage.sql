-- Inbox triage (from the "Re-Architect Your Firm" Inbox Triage agent), built on the Docket inbox scan.
-- Each person opts in. Every new email is labelled Needs Me / Delegate / FYI / Low (as an Outlook
-- category); Needs Me and Delegate emails get a reply or forward DRAFT saved in their Outlook Drafts.
-- Nothing is ever sent or deleted. Archiving FYI and Low is a separate opt-in, off by default.

create table docket_triage_settings (
  staff_id uuid primary key references staff (id) on delete cascade,
  enabled boolean not null default false,
  vip_list text not null default '',          -- clients, prospects, people whose email always comes first
  routing_rules text not null default '',     -- "Payroll questions -> Maya", one per line
  always_needs_me text not null default '',   -- topics that always come to this person
  always_low text not null default '',        -- senders / topics to always treat as Low
  voice text not null default 'warm, direct, brief',
  sign_off text not null default '',
  make_drafts boolean not null default true,
  archive_fyi_low boolean not null default false,
  label_prefix text not null default 'AI/',
  updated_at timestamptz not null default now()
);
alter table docket_triage_settings enable row level security;
create policy "triage settings readable by owner" on docket_triage_settings
  for select to authenticated using (staff_id = current_staff_id());
create policy "triage settings insertable by owner" on docket_triage_settings
  for insert to authenticated with check (staff_id = current_staff_id());
create policy "triage settings updatable by owner" on docket_triage_settings
  for update to authenticated
  using (staff_id = current_staff_id()) with check (staff_id = current_staff_id());

-- Every email the triage has handled, so a re-check never labels or drafts the same email twice.
-- Server-only (RLS on, no policies).
create table docket_triage_seen (
  staff_id uuid not null references staff (id) on delete cascade,
  msg_key text not null,
  label text not null check (label in ('needs_me', 'delegate', 'fyi', 'low')),
  draft_made boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (staff_id, msg_key)
);
alter table docket_triage_seen enable row level security;

-- One row per scan that triaged something: the summary the person reads.
create table docket_triage_runs (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references staff (id) on delete cascade,
  run_at timestamptz not null default now(),
  checked int not null default 0,
  counts jsonb not null default '{}'::jsonb,   -- {"needs_me": 3, "delegate": 1, "fyi": 8, "low": 12}
  items jsonb not null default '[]'::jsonb,    -- [{label, from, subject, line, link, deadline, delegate, unsure, draft}]
  notes text
);
create index docket_triage_runs_staff_idx on docket_triage_runs (staff_id, run_at desc);
alter table docket_triage_runs enable row level security;
create policy "triage runs readable by owner" on docket_triage_runs
  for select to authenticated using (staff_id = current_staff_id());
