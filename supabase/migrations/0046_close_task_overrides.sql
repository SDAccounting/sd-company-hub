-- A standing task can take over a generated one (a master-checklist task or an account's intake/reconcile step),
-- so any task can be given its own repeat schedule.
alter table client_close_extra_tasks
  add column if not exists replaces_template_item_id uuid references close_checklist_template_items (id) on delete set null,
  add column if not exists replaces_account_id uuid references client_financial_accounts (id) on delete set null,
  add column if not exists replaces_account_kind text check (replaces_account_kind in ('intake', 'reconcile'));

alter table close_checklist_items
  add column if not exists source_account_id uuid references client_financial_accounts (id) on delete set null,
  add column if not exists source_account_kind text check (source_account_kind in ('intake', 'reconcile'));
