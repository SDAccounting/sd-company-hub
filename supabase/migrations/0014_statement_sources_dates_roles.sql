-- Statement sources, due dates and Preparer/Reviewer roles for the Close Tracker.
--
-- Accounts: how and when each statement arrives, who provides it, and how-to
-- instructions (including which Claude skill to use).
-- Clients: default categorize-by and close-by days of the month.
-- Tasks (master template, client standing tasks, and the copies inside a
-- started close): Preparer or Reviewer, a due-date rule, how-to and skill.
--
-- A close is for a PREVIOUS month and is worked in the following month:
-- statements dated in October, categorized by Nov 7, closed by Nov 25.

-- ---- accounts ----
alter table client_financial_accounts
  add column statement_source text not null default 'bank_feed'
    check (statement_source in ('bank_feed', 'client_sends', 'platform', 'other')),
  add column statement_day integer check (statement_day between 1 and 31),
  add column categorize_day integer check (categorize_day between 1 and 31),
  add column close_day integer check (close_day between 1 and 31),
  add column provided_by_staff_id uuid references staff (id) on delete set null,
  add column how_to text,
  add column claude_skill text,
  add column source_url text;

-- ---- clients ----
alter table clients
  add column categorize_day integer not null default 7 check (categorize_day between 1 and 31),
  add column close_day integer not null default 25 check (close_day between 1 and 31);

-- ---- tasks ----
-- role: who does it. due_basis: which date it hangs off (null = the phase's
-- usual one: Intake -> statement, review phases -> categorize, the rest ->
-- close). due_offset_days moves it later (+) or earlier (-) from that date.
alter table close_checklist_template_items
  add column role text not null default 'preparer' check (role in ('preparer', 'reviewer')),
  add column due_basis text check (due_basis in ('statement', 'categorize', 'close')),
  add column due_offset_days integer not null default 0,
  add column how_to text,
  add column claude_skill text;

alter table client_close_extra_tasks
  add column role text not null default 'preparer' check (role in ('preparer', 'reviewer')),
  add column due_basis text check (due_basis in ('statement', 'categorize', 'close')),
  add column due_offset_days integer not null default 0,
  add column how_to text,
  add column claude_skill text;

alter table close_checklist_items
  add column role text not null default 'preparer' check (role in ('preparer', 'reviewer')),
  add column due_date date,
  add column how_to text,
  add column claude_skill text;

-- Sensible starting roles for the master checklist: the final review and the
-- send-to-client step belong to the reviewer.
update close_checklist_template_items set role = 'reviewer' where phase in ('Final Review', 'Wrap-up');

-- Platform reports (Shopify, Wix, Wise, Stripe) are pulled by Muhammad.
-- (Set in the account import, not here.)
