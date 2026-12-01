-- RUN THIS IN THE *OLD* REMITTANCE DASHBOARD'S SUPABASE PROJECT (the one the
-- sd-remittance-dashboard site uses), NOT in the Company Hub project.
--
-- It stops the public key in that site's page from reading or writing client
-- data. After it runs, the old dashboard website will stop working (it reads
-- everything with that key). The old reminder/notify jobs use the service key,
-- which is unaffected. A full backup of the data is in your home folder:
-- remittance-dashboard-backup-2026-11-30.json
--
-- Tables only; the filing-proofs storage bucket is left alone for now.

do $$
declare r record;
begin
  for r in
    select tablename from pg_tables
    where schemaname = 'public'
      and tablename in ('clients', 'remittance_state', 'pay_config', 'workflow_partners', 'audit_log')
  loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;

  for r in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('clients', 'remittance_state', 'pay_config', 'workflow_partners', 'audit_log')
  loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- Check: this should now return 0 rows when run as the public (anon) role.
-- select count(*) from public.clients;
