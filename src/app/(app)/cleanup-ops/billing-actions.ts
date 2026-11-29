"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

async function requireAdmin() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") throw new Error("Forbidden");
  return access.staff;
}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const dateOrNull = (f: FormData, k: string) => text(f, k) || null;
function numberOrNull(f: FormData, k: string): number | null {
  const v = text(f, k);
  if (v === "") return null;
  const parsed = Number(v);
  return Number.isFinite(parsed) ? parsed : null;
}
/** "5" or "5.5" typed as a percent -> 0.05 / 0.055 (null when blank). */
function ratePercent(f: FormData, k: string): number | null {
  const v = numberOrNull(f, k);
  return v === null ? null : Math.round(v * 100) / 10000;
}

function revalidateFinance(engagementId?: string) {
  revalidatePath("/cleanup-ops/finance");
  revalidatePath("/cleanup-ops/commission");
  if (engagementId) revalidatePath(`/cleanup-ops/${engagementId}`);
}

export async function saveBilling(_prev: unknown, formData: FormData) {
  await requireAdmin();
  const engagementId = text(formData, "engagementId");
  const totalFee = numberOrNull(formData, "totalFee") ?? 0;
  const taxCarveout = numberOrNull(formData, "taxCarveout") ?? 0;
  const billingType = text(formData, "billingType");

  if (!engagementId) return { error: "Missing engagement." };
  if (!["fifty_fifty", "upfront_100", "custom"].includes(billingType)) return { error: "Pick a billing type." };
  if (totalFee < 0 || taxCarveout < 0) return { error: "Fees can't be negative." };
  if (taxCarveout > totalFee) return { error: "The tax carve-out can't be more than the total fee." };

  // Same rules as the old app: a 100%-upfront year is one payment, stored as the
  // same date in both fields; override amounts only apply to custom billing.
  const depositPaidOn = dateOrNull(formData, "depositPaidOn");
  const balancePaidOn = billingType === "upfront_100" ? depositPaidOn : dateOrNull(formData, "balancePaidOn");
  const custom = billingType === "custom";

  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_engagement_billing").upsert(
    {
      engagement_id: engagementId,
      total_fee: totalFee,
      tax_carveout: taxCarveout,
      billing_type: billingType,
      deposit_paid_on: depositPaidOn,
      deposit_collected_override: custom ? numberOrNull(formData, "depositOverride") : null,
      balance_paid_on: balancePaidOn,
      balance_collected_override: custom ? numberOrNull(formData, "balanceOverride") : null,
      commission_staff_id: text(formData, "commissionStaffId") || null,
      commission_rate: ratePercent(formData, "commissionRatePct"),
      carveout_confirmed: formData.get("carveoutConfirmed") === "on",
      carveout_note: text(formData, "carveoutNote") || null,
      excluded_setup_fees: numberOrNull(formData, "excludedSetupFees") ?? 0,
    },
    { onConflict: "engagement_id" },
  );
  if (error) return { error: error.message };

  revalidateFinance(engagementId);
  return { success: "Billing saved." };
}

export async function addExtraFee(_prev: unknown, formData: FormData) {
  await requireAdmin();
  const engagementId = text(formData, "engagementId");
  const description = text(formData, "description");
  const amount = numberOrNull(formData, "amount");
  const taxCarveout = numberOrNull(formData, "taxCarveout") ?? 0;

  if (!description) return { error: "Describe the fee." };
  if (amount === null || amount <= 0) return { error: "Enter the fee amount." };
  if (taxCarveout > amount) return { error: "The tax carve-out can't be more than the amount." };

  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_extra_fees").insert({
    engagement_id: engagementId,
    description,
    amount,
    tax_carveout: taxCarveout,
    agreed_on: dateOrNull(formData, "agreedOn"),
    invoiced_on: dateOrNull(formData, "invoicedOn"),
    paid_on: dateOrNull(formData, "paidOn"),
    commissionable: formData.get("commissionable") === "on",
    commission_rate: ratePercent(formData, "commissionRatePct"),
    note: text(formData, "note") || null,
  });
  if (error) return { error: error.message };

  revalidateFinance(engagementId);
  return { success: "Fee added." };
}

export async function setExtraFeePaid(id: string, engagementId: string, paidOn: string | null) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_extra_fees").update({ paid_on: paidOn }).eq("id", id);
  if (error) return { error: error.message };
  revalidateFinance(engagementId);
  return {};
}

export async function deleteExtraFee(id: string, engagementId: string) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_extra_fees").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidateFinance(engagementId);
  return {};
}

export async function recordPayout(_prev: unknown, formData: FormData) {
  const admin = await requireAdmin();
  const staffId = text(formData, "staffId");
  const paidOn = text(formData, "paidOn");
  const quarter = text(formData, "quarter");
  const amount = numberOrNull(formData, "amount");

  if (!staffId) return { error: "Pick who was paid." };
  if (!paidOn) return { error: "Enter the date it was paid." };
  if (!/^\d{4}-Q[1-4]$/.test(quarter)) return { error: "Quarter should look like 2026-Q3." };
  if (amount === null || amount <= 0) return { error: "Enter the amount paid." };

  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_commission_payouts").insert({
    staff_id: staffId,
    paid_on: paidOn,
    quarter_covered: quarter,
    amount,
    method_note: text(formData, "method") || null,
    created_by: admin.id,
  });
  if (error) return { error: error.message };

  revalidateFinance();
  return { success: "Payout recorded." };
}

export async function deletePayout(id: string) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_commission_payouts").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidateFinance();
  return {};
}

/** Default commission rate plus which staff earn commission and at what personal rate. */
export async function saveFinanceSettings(_prev: unknown, formData: FormData) {
  await requireAdmin();
  const defaultRate = ratePercent(formData, "defaultRatePct");
  if (defaultRate === null) return { error: "Enter the default commission rate." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("cleanup_settings")
    .upsert({ key: "default_commission_rate", value: defaultRate }, { onConflict: "key" });
  if (error) return { error: error.message };

  const { data: staff } = await supabase.from("staff").select("id").returns<{ id: string }[]>();
  const rows = (staff ?? []).map((s) => ({
    staff_id: s.id,
    earns_commission: formData.get(`earns_${s.id}`) === "on",
    commission_rate: ratePercent(formData, `rate_${s.id}`),
  }));
  const { error: staffError } = await supabase.from("cleanup_staff_finance").upsert(rows, { onConflict: "staff_id" });
  if (staffError) return { error: staffError.message };

  revalidateFinance();
  revalidatePath("/settings/cleanup-finance");
  revalidatePath("/cleanup-ops/settings");
  return { success: "Saved." };
}

/** Target / floor margin, overhead loading and the fallback hourly cost for Pricing. */
export async function saveMarginSettings(_prev: unknown, formData: FormData) {
  await requireAdmin();
  const target = numberOrNull(formData, "targetPct");
  const floor = numberOrNull(formData, "floorPct");
  const overhead = numberOrNull(formData, "overheadPct");
  const fallback = numberOrNull(formData, "fallbackCost");
  if (target === null || floor === null || overhead === null || fallback === null) {
    return { error: "Fill in all four numbers." };
  }
  if (floor > target) return { error: "The floor can't be higher than the target." };

  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_settings").upsert(
    [
      { key: "target_margin_pct", value: target / 100 },
      { key: "margin_floor_pct", value: floor / 100 },
      { key: "overhead_uplift_pct", value: overhead / 100 },
      { key: "default_hourly_cost", value: fallback },
    ],
    { onConflict: "key" },
  );
  if (error) return { error: error.message };
  revalidatePath("/cleanup-ops/pricing");
  revalidatePath("/cleanup-ops/settings");
  return { success: "Saved." };
}

/** Adds an effective-dated hourly cost; a second rate for the same day replaces the first. */
export async function addCostRate(_prev: unknown, formData: FormData) {
  await requireAdmin();
  const staffId = text(formData, "staffId");
  const rate = numberOrNull(formData, "rate");
  const from = text(formData, "effectiveFrom");
  if (!staffId || !from) return { error: "Pick the person and the date it starts." };
  if (rate === null || rate <= 0) return { error: "Enter the hourly cost." };

  const supabase = await createClient();
  await supabase.from("cleanup_staff_cost_rates").delete().eq("staff_id", staffId).eq("effective_from", from);
  const { error } = await supabase
    .from("cleanup_staff_cost_rates")
    .insert({ staff_id: staffId, hourly_cost: rate, effective_from: from });
  if (error) return { error: error.message };

  revalidatePath("/settings/cleanup-finance");
  revalidatePath("/cleanup-ops/settings");
  revalidatePath("/cleanup-ops/pricing");
  return { success: "Rate saved." };
}

/** Edits to the default checklist only affect engagements created from now on. */
export async function addTemplateItem(phase: string, title: string, adminOnly: boolean): Promise<{ error?: string }> {
  await requireAdmin();
  if (!title.trim()) return { error: "Enter the step." };
  const supabase = await createClient();

  const { data: template } = await supabase
    .from("cleanup_checklist_templates")
    .select("id")
    .eq("is_default", true)
    .eq("active", true)
    .maybeSingle<{ id: string }>();
  if (!template) return { error: "There's no default checklist template." };

  const { data: phaseRows } = await supabase
    .from("cleanup_checklist_template_items")
    .select("sort_order")
    .eq("template_id", template.id)
    .eq("phase", phase)
    .order("sort_order", { ascending: false })
    .limit(1)
    .returns<{ sort_order: number }[]>();

  const { error } = await supabase.from("cleanup_checklist_template_items").insert({
    template_id: template.id,
    phase,
    title: title.trim(),
    // just after the last step of this phase, so it stays in the phase's block
    sort_order: (phaseRows?.[0]?.sort_order ?? 0) + 1,
    admin_only: adminOnly,
  });
  if (error) return { error: error.message };
  revalidatePath("/settings/cleanup-template");
  revalidatePath("/cleanup-ops/settings");
  return {};
}

export async function deleteTemplateItem(id: string): Promise<{ error?: string }> {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_checklist_template_items").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/settings/cleanup-template");
  revalidatePath("/cleanup-ops/settings");
  return {};
}
