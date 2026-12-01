import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { REMIT_BY_TAX, REMIT_TYPES, type ScheduleRow } from "@/lib/remit";
import { SettingsTable, type SettingsClient } from "./settings-table";

export const dynamic = "force-dynamic";

interface ClientRow {
  id: string;
  display_name: string;
  email: string | null;
  remit_owner_staff_id: string | null;
  remit_contact_first: string | null;
  remit_notes: string | null;
  month_end_freq: "none" | "monthly" | "quarterly" | "annual";
  month_end_anchor: number;
  month_end_annual_month: string | null;
}

export default async function RemittanceSettingsPage() {
  const access = await getStaffAccess();
  if (!access.staff) return null;

  const supabase = await createClient();
  const [{ data: clients }, { data: taxRows }, { data: staff }] = await Promise.all([
    supabase
      .from("clients")
      .select("id, display_name, email, remit_owner_staff_id, remit_contact_first, remit_notes, month_end_freq, month_end_anchor, month_end_annual_month")
      .eq("status", "active")
      .order("display_name")
      .returns<ClientRow[]>(),
    supabase
      .from("client_tax_accounts")
      .select("client_id, tax_type, filing_months, we_pay, we_file, account_number")
      .returns<{ client_id: string; tax_type: string; filing_months: string[] | null; we_pay: boolean; we_file: boolean; account_number: string | null }[]>(),
    supabase.from("staff").select("id, full_name").eq("active", true).order("full_name").returns<{ id: string; full_name: string }[]>(),
  ]);

  const byClient = new Map<string, Map<string, ScheduleRow>>();
  for (const t of taxRows ?? []) {
    const type = REMIT_BY_TAX.get(t.tax_type);
    if (!type) continue;
    const m = byClient.get(t.client_id) ?? new Map<string, ScheduleRow>();
    m.set(type.key, { key: type.key, months: t.filing_months ?? [], wePay: t.we_pay, weFile: t.we_file, accountNumber: t.account_number ?? "" });
    byClient.set(t.client_id, m);
  }

  const rows: SettingsClient[] = (clients ?? []).map((c) => ({
    id: c.id,
    name: c.display_name,
    email: c.email ?? "",
    ownerId: c.remit_owner_staff_id,
    contactFirst: c.remit_contact_first ?? "",
    notes: c.remit_notes ?? "",
    monthEnd: { freq: c.month_end_freq, anchor: c.month_end_anchor, annualMonth: c.month_end_annual_month ?? "" },
    rows: REMIT_TYPES.map((t) => byClient.get(c.id)?.get(t.key) ?? { key: t.key, months: [], wePay: false, weFile: true, accountNumber: "" }),
  }));

  return (
    <div className="space-y-4">
      <div>
        <Link href="/tax-remittance" className="text-sm text-slate-500 hover:text-slate-900">
          ← Back to the tracker
        </Link>
        <h1 className="mt-1 text-lg font-semibold text-slate-900">Remittance settings</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Every client&apos;s remittance schedule. Click a row to change its months, who pays and files, owner and year-end.
          This is the same information as each client&apos;s Tax &amp; Payroll tab, so a change in either place shows in both.
          To add a brand-new client, add them under Clients first.
        </p>
      </div>
      <SettingsTable clients={rows} staff={(staff ?? []).map((s) => ({ id: s.id, name: s.full_name }))} />
    </div>
  );
}
