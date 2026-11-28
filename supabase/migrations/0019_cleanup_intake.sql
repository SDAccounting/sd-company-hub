-- Cleanup Ops phase 3: the Ignition intake queue. Accepted proposals that look
-- like cleanup / catch-up work are POSTed to /api/intake/scan by a scheduled
-- job and wait here until an admin confirms the year split and tax carve-out.

create type intake_status as enum ('pending', 'confirmed', 'dismissed');

create table cleanup_intake_queue (
  id uuid primary key default gen_random_uuid(),
  ignition_proposal_slug text not null unique,
  ignition_proposal_ref text,
  proposal_name text not null,
  client_name text not null,
  ignition_client_slug text,
  accepted_at timestamptz,
  total_value numeric(12, 2),
  currency text not null default 'CAD',
  match_reason text,
  raw jsonb,
  status intake_status not null default 'pending',
  matched_client_id uuid references clients (id) on delete set null,
  reviewed_by uuid references staff (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

create index cleanup_intake_queue_status_idx on cleanup_intake_queue (status);

alter table cleanup_intake_queue enable row level security;

-- The endpoint itself writes with the service role; people only ever read and
-- review it, and only admins do.
create policy "cleanup intake admin only"
  on cleanup_intake_queue for all to authenticated
  using (current_staff_role() = 'admin') with check (current_staff_role() = 'admin');
