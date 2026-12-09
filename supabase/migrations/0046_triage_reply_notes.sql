-- Inbox triage: a notes box where each person describes how they answer common requests.
-- The reply writer follows these notes when it drafts a reply from the full email.
alter table docket_triage_settings add column if not exists reply_notes text not null default '';
