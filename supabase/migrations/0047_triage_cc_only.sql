-- Inbox triage: remember which emails the person was only CC'd on (addressed to a client, not to them),
-- so the morning briefing can list them in their own section.
alter table docket_triage_seen add column if not exists cc_only boolean not null default false;
