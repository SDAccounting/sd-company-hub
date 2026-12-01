"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { REMIT_BY_KEY, MONTHS, frequencyLabel, sortMonths, type MonthEndSetup, type ScheduleRow } from "@/lib/remit";

/**
 * Saves a client's whole remittance schedule from the Tax & Payroll editor.
 * One client_tax_accounts row per tax type: no months means no row.
 */
export async function saveRemitSchedule(
  clientId: string,
  input: { ownerStaffId: string | null; contactFirst: string; notes: string; rows: ScheduleRow[]; monthEnd: MonthEndSetup },
): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const supabase = await createClient();

  const { data: existing, error: readError } = await supabase
    .from("client_tax_accounts")
    .select("id, tax_type")
    .eq("client_id", clientId)
    .returns<{ id: string; tax_type: string }[]>();
  if (readError) return { error: readError.message };

  for (const row of input.rows) {
    const type = REMIT_BY_KEY.get(row.key);
    if (!type) continue;
    const months = sortMonths(row.months.filter((m) => (MONTHS as readonly string[]).includes(m)));
    const mine = (existing ?? []).filter((e) => e.tax_type === type.tax);

    if (months.length === 0) {
      if (mine.length > 0) {
        const { error } = await supabase.from("client_tax_accounts").delete().in("id", mine.map((m) => m.id));
        if (error) return { error: error.message };
      }
      continue;
    }

    const values = {
      filing_months: months,
      frequency: frequencyLabel(months),
      we_pay: type.canPay ? row.wePay : false,
      we_file: row.weFile,
      account_number: row.accountNumber.trim() || null,
    };

    if (mine.length === 0) {
      const { error } = await supabase
        .from("client_tax_accounts")
        .insert({ client_id: clientId, tax_type: type.tax, ...values });
      if (error) return { error: error.message };
    } else {
      const { error } = await supabase.from("client_tax_accounts").update(values).eq("id", mine[0].id);
      if (error) return { error: error.message };
      if (mine.length > 1) {
        const { error: dupError } = await supabase
          .from("client_tax_accounts")
          .delete()
          .in("id", mine.slice(1).map((m) => m.id));
        if (dupError) return { error: dupError.message };
      }
    }
  }

  const { data: saved, error: clientError } = await supabase
    .from("clients")
    .update({
      remit_owner_staff_id: input.ownerStaffId || null,
      remit_contact_first: input.contactFirst.trim() || null,
      remit_notes: input.notes.trim() || null,
      month_end_freq: input.monthEnd.freq,
      month_end_anchor: Math.min(2, Math.max(0, Math.round(input.monthEnd.anchor))),
      month_end_annual_month: input.monthEnd.freq === "annual" && input.monthEnd.annualMonth ? input.monthEnd.annualMonth : null,
    })
    .eq("id", clientId)
    .select("id");
  if (clientError) return { error: clientError.message };
  if (!saved || saved.length === 0) return { error: "You don't have permission to edit this client." };

  revalidatePath(`/clients/${clientId}`);
  return {};
}
