"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { createEngagementRecord } from "@/lib/cleanup-create";

async function requireAdmin() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") throw new Error("Forbidden");
  return access.staff;
}

interface YearInput {
  period_label: string;
  scope_label: string;
  total_fee: string;
  tax_carveout: string;
}

/**
 * Turns one accepted Ignition proposal into one engagement per cleanup year,
 * each with its fee and tax carve-out, then marks the proposal confirmed.
 */
export async function confirmIntake(_prev: unknown, formData: FormData) {
  const admin = await requireAdmin();
  const queueId = String(formData.get("queueId") ?? "");
  let clientId = String(formData.get("clientId") ?? "");
  const newClientName = String(formData.get("newClientName") ?? "").trim();
  const assignedStaffId = String(formData.get("assignedStaffId") ?? "") || null;
  const commissionStaffId = String(formData.get("commissionStaffId") ?? "") || null;

  let years: YearInput[];
  try {
    years = JSON.parse(String(formData.get("years") ?? "[]"));
  } catch {
    return { error: "Couldn't read the years." };
  }
  const usable = years.filter((y) => y.period_label?.trim());
  if (usable.length === 0) return { error: "Add at least one cleanup year." };

  const supabase = await createClient();
  const { data: row } = await supabase
    .from("cleanup_intake_queue")
    .select("id, status, proposal_name, ignition_proposal_slug, ignition_proposal_ref, ignition_client_slug")
    .eq("id", queueId)
    .maybeSingle<{
      id: string;
      status: string;
      proposal_name: string;
      ignition_proposal_slug: string;
      ignition_proposal_ref: string | null;
      ignition_client_slug: string | null;
    }>();
  if (!row) return { error: "That proposal isn't in the queue." };
  if (row.status !== "pending") return { error: "That proposal has already been reviewed." };

  if (!clientId) {
    if (!newClientName) return { error: "Pick or name the client." };
    const { data: client, error } = await supabase
      .from("clients")
      .insert({
        legal_name: newClientName,
        display_name: newClientName,
        status: "active",
        ignition_client_slug: row.ignition_client_slug,
      })
      .select("id")
      .single<{ id: string }>();
    if (error || !client) return { error: error?.message ?? "Couldn't create the client." };
    clientId = client.id;
  }

  for (const year of usable) {
    const result = await createEngagementRecord(supabase, {
      clientId,
      periodLabel: year.period_label.trim(),
      scopeLabel: year.scope_label.trim() || year.period_label.trim(),
      assignedStaffId,
      proposalSlug: row.ignition_proposal_slug,
      proposalRef: row.ignition_proposal_ref,
    });
    if (result.error) return { error: `${year.period_label}: ${result.error}` };

    const { error: billError } = await supabase.from("cleanup_engagement_billing").upsert(
      {
        engagement_id: result.id,
        total_fee: Number(year.total_fee || 0),
        tax_carveout: Number(year.tax_carveout || 0),
        commission_staff_id: commissionStaffId,
        carveout_confirmed: true,
      },
      { onConflict: "engagement_id" },
    );
    if (billError) return { error: `${year.period_label}: ${billError.message}` };
  }

  const { error: queueError } = await supabase
    .from("cleanup_intake_queue")
    .update({
      status: "confirmed",
      matched_client_id: clientId,
      reviewed_by: admin.id,
      reviewed_at: new Date().toISOString(),
      review_note: `${usable.length} cleanup year${usable.length > 1 ? "s" : ""} created`,
    })
    .eq("id", queueId);
  if (queueError) return { error: queueError.message };

  revalidatePath("/cleanup-ops");
  revalidatePath("/cleanup-ops/intake");
  revalidatePath("/cleanup-ops/finance");
  return { success: `${usable.length} cleanup year${usable.length > 1 ? "s" : ""} created.` };
}

export async function dismissIntake(id: string): Promise<{ error?: string }> {
  const admin = await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase
    .from("cleanup_intake_queue")
    .update({ status: "dismissed", reviewed_by: admin.id, reviewed_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/cleanup-ops/intake");
  return {};
}
