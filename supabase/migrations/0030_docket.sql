-- Docket: everyone's personal to-do board (Next 24 hours / This week / Future),
-- with tasks that colleagues can assign to each other. Moved over from the
-- standalone Docket artifacts. Separate from `tasks`, which follows the close
-- checklists.
--
-- Privacy: you see tasks on your own board and tasks you created for someone
-- else. Admins see everyone's.

create table docket_tasks (
  id uuid primary key default gen_random_uuid(),
  assignee_staff_id uuid not null references staff (id) on delete cascade,
  created_by_staff_id uuid references staff (id) on delete set null,
  text text not null check (length(btrim(text)) > 0),
  bucket text not null default 'week' check (bucket in ('today', 'week', 'future')),
  done boolean not null default false,
  done_at timestamptz,
  kind text not null default '✓',
  source text not null default 'typed', -- typed | voice | email | meeting
  from_email text,
  web_link text,
  unseen boolean not null default false, -- assigned by someone else and not yet acknowledged
  legacy_id text unique, -- id in the old Docket artifact, so the one-time import can be re-run safely
  created_at timestamptz not null default now()
);

create index docket_tasks_assignee_idx on docket_tasks (assignee_staff_id, done);

alter table docket_tasks enable row level security;

create policy "docket tasks readable by assignee, creator and admins"
  on docket_tasks for select to authenticated
  using (
    assignee_staff_id = current_staff_id()
    or created_by_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
  );

create policy "any staff can add a docket task"
  on docket_tasks for insert to authenticated
  with check (current_staff_role() is not null and created_by_staff_id = current_staff_id());

create policy "docket tasks editable by assignee, creator and admins"
  on docket_tasks for update to authenticated
  using (
    assignee_staff_id = current_staff_id()
    or created_by_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
  )
  with check (
    assignee_staff_id = current_staff_id()
    or created_by_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
  );

create policy "docket tasks deletable by assignee, creator and admins"
  on docket_tasks for delete to authenticated
  using (
    assignee_staff_id = current_staff_id()
    or created_by_staff_id = current_staff_id()
    or current_staff_role() = 'admin'
  );
