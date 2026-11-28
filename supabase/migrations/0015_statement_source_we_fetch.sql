-- Adds a fourth way a statement can arrive: "we fetch it from the client's
-- own bank site" (needs their login, which will live in a password manager
-- link, never in the Hub).
do $$
declare
  c text;
begin
  select conname into c
  from pg_constraint
  where conrelid = 'client_financial_accounts'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%statement_source%';
  if c is not null then
    execute format('alter table client_financial_accounts drop constraint %I', c);
  end if;
end $$;

alter table client_financial_accounts
  add constraint client_financial_accounts_statement_source_check
  check (statement_source in ('bank_feed', 'we_fetch', 'client_sends', 'platform', 'other'));
