-- Monthly close, version 2: the checklist now follows the structure the firm
-- already works in Double (Pre-Close -> Transaction Review -> Payee/Entity
-- Review -> Account Reconciliation -> Final Review), plus client-specific
-- extra tasks.
--
-- How a close is built (see startClose in close-tracker/actions.ts):
--   1. every item of the default template below, then
--   2. one "Reconcile <account>" step per active row in
--      client_financial_accounts (sort_order 400-479), then
--   3. that client's rows in client_close_extra_tasks (filtered by month).
--
-- In Double the review items are automatic reports pulled from QBO. In the
-- Hub they are manual review steps -- there is no QBO connection yet.
--
-- Safe to run once. Existing closes already started keep their own copied
-- items; nothing started is changed.

do $$
declare
  tid uuid;
begin
  select id into tid from close_checklist_templates where is_default limit 1;
  if tid is null then
    insert into close_checklist_templates (name, is_default, active)
    values ('Standard Monthly Close', true, true)
    returning id into tid;
  end if;

  delete from close_checklist_template_items where template_id = tid;

  insert into close_checklist_template_items (template_id, phase, title, sort_order) values
    -- Intake (the firm's own steps; Double has no equivalent)
    (tid, 'Intake', 'Request bank & credit card statements', 10),
    (tid, 'Intake', 'Confirm all statements received', 20),

    (tid, 'Pre-Close', 'Make sure all transactions in the bank feeds are coded', 100),

    (tid, 'Transaction Review', 'Clear uncategorized transactions', 200),
    (tid, 'Transaction Review', 'Review transactions without payees', 210),
    (tid, 'Transaction Review', 'Review transactions auto-added by bank rules', 220),
    (tid, 'Transaction Review', 'Review transactions coded to parent accounts', 230),
    (tid, 'Transaction Review', 'Review tax inconsistencies (same payee, different tax codes)', 240),
    (tid, 'Transaction Review', 'Review expense inconsistencies (same payee, different accounts)', 250),
    (tid, 'Transaction Review', 'Review transactions over $1,000', 260),
    (tid, 'Transaction Review', 'Review expenses & bills without attachments', 270),

    (tid, 'Payee/Entity Review', 'Review newly added vendors', 300),
    (tid, 'Payee/Entity Review', 'Review duplicate vendors', 310),
    (tid, 'Payee/Entity Review', 'Review newly added customers', 320),
    (tid, 'Payee/Entity Review', 'Review duplicate customers', 330),
    (tid, 'Payee/Entity Review', 'Review newly added accounts', 340),

    -- One "Reconcile <account>" step per client account is inserted at
    -- sort_order 400-479 when a close is started.
    (tid, 'Account Reconciliation',
      'Review and fix outstanding transactions before month-end that are not A/R or A/P related (potential duplicates)', 480),

    (tid, 'Final Review', 'Profit & loss: detailed review of accounts, including proper tax codes', 600),
    (tid, 'Final Review', 'Balance sheet: detailed review of accounts', 610),
    (tid, 'Final Review', 'Statement of cash flows', 620),
    (tid, 'Final Review', 'A/R aging summary: review and confirm questionable outstanding A/R', 630),
    (tid, 'Final Review', 'A/P aging summary: review and confirm questionable outstanding A/P', 640),

    (tid, 'Wrap-up', 'Send financials to client', 700);
end $$;

-- Which clients are on the monthly Close Tracker. The list used to show every
-- active client; now only clients flagged here appear (the pilot group).
alter table clients add column in_close_tracker boolean not null default false;

update clients set in_close_tracker = true
where display_name in (
  'Beyond Pottery', 'CDI Demolition', 'Contra Agency', 'DTF Transfers', 'Galeforce Masonry',
  'Grade A Studios', 'GrowthPod', 'GV Canada', 'Haylor Electric', 'Joe Apps',
  'Pakman Disposal Services Ltd.', 'RC Labelle Enterprises'
);

-- Tasks that only apply to one client (e.g. a Wix payout match, a quarterly
-- CRA review). only_months = null means every month; {3,6,9,12} means only
-- the closes for those calendar months (quarter ends).
create table client_close_extra_tasks (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients (id) on delete cascade,
  phase text not null default 'Additional Items',
  title text not null,
  sort_order integer not null default 900,
  only_months integer[],
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index client_close_extra_tasks_client_id_idx on client_close_extra_tasks (client_id) where active;

alter table client_close_extra_tasks enable row level security;

create policy "client close extra tasks readable by authenticated staff"
  on client_close_extra_tasks for select to authenticated using (true);
create policy "client close extra tasks manageable by admins and managers"
  on client_close_extra_tasks for all to authenticated
  using (current_staff_role() in ('admin', 'manager'))
  with check (current_staff_role() in ('admin', 'manager'));
