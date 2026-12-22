"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { ClientStatus } from "@/lib/types";
import { claudeFolderPath } from "@/lib/claude-folder";

const TEXT_FIELDS = [
  "legal_name",
  "display_name",
  "entity_type",
  "contact_name",
  "email",
  "phone",
  "address",
  "cra_business_number",
  "hst_number",
  "payroll_account_number",
  "wsib_number",
  "eht_number",
  "year_end",
  "accounting_software",
  "accountant_firm",
  "accountant_name",
  "accountant_phone",
  "accountant_email",
  "reporting_frequency",
  "payroll_frequency",
  "payroll_platform",
  "sop_url",
  "claude_folder_url",
  "sop_content",
  "notes",
] as const;

export async function updateClient(clientId: string, formData: FormData) {
  const supabase = await createClient();

  const update: Record<string, string | number | boolean | null> = {};
  for (const field of TEXT_FIELDS) {
    const value = String(formData.get(field) ?? "").trim();
    update[field] = value === "" ? null : value;
  }

  if (update.claude_folder_url && !claudeFolderPath(String(update.claude_folder_url))) {
    throw new Error("Couldn't save client: open the client's Claude folder in SharePoint and paste the link from the address bar (not Copy link).");
  }

  update.status = String(formData.get("status") ?? "active") as ClientStatus;
  update.runs_payroll = formData.get("runs_payroll") === "on";

  update.service_level = String(formData.get("service_level") ?? "monthly") === "year_end_only" ? "year_end_only" : "monthly";
  update.in_close_tracker = formData.get("in_close_tracker") === "on";
  update.auto_month_end = formData.get("auto_month_end") === "on";

  const { data: staffRows } = await supabase.from("staff").select("id, full_name").eq("active", true);
  const nameOf = (id: string) => staffRows?.find((s) => s.id === id)?.full_name ?? null;
  for (const role of ["preparer", "reviewer"] as const) {
    const id = String(formData.get(`${role}_staff_id`) ?? "");
    update[`${role}_staff_id`] = id || null;
    if (id) {
      const n = nameOf(id); // null when the person is hidden from you: keep the stored name
      if (n) update[`${role}_name`] = n;
    }
  }

  const { data: saved, error } = await supabase.from("clients").update(update).eq("id", clientId).select("id");

  if (error) {
    throw new Error(`Couldn't save client: ${error.message}`);
  }
  // A write blocked by access rules reports no error, just zero rows changed.
  if (!saved || saved.length === 0) {
    throw new Error("Couldn't save client: you don't have permission to edit this client.");
  }

  // Billing rate: only admins/managers see or change it (the table's access rules enforce this).
  if (formData.has("billing_rate")) {
    const rate = String(formData.get("billing_rate") ?? "").trim();
    const { error: billingError } = await supabase.from("client_billing").upsert({
      client_id: clientId,
      billing_rate: rate === "" ? null : Number(rate),
      billing_frequency: String(formData.get("billing_frequency") ?? "").trim() || null,
      updated_at: new Date().toISOString(),
    });
    if (billingError) throw new Error(`Couldn't save billing: ${billingError.message}`);
  }

  revalidatePath(`/clients/${clientId}`);
  redirect(`/clients/${clientId}`);
}
