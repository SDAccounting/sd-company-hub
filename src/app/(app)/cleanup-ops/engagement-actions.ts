"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import { ACCOUNT_KIND_LABEL } from "@/lib/cleanup";
import { accountItems, generalItems, loadStampSources } from "@/lib/cleanup-stamp";
import type { CleanupAccountKind } from "@/lib/types";

const VALID_KINDS = new Set(Object.keys(ACCOUNT_KIND_LABEL));

interface NewAccount {
  kind: CleanupAccountKind;
  name: string;
}

function parseAccounts(raw: string): NewAccount[] | null {
  try {
    const parsed = JSON.parse(raw) as { kind?: string; name?: string }[];
    if (!Array.isArray(parsed)) return null;
    const accounts: NewAccount[] = [];
    for (const a of parsed) {
      const name = (a.name ?? "").trim();
      if (!a.kind || !VALID_KINDS.has(a.kind)) return null;
      if (!name) continue;
      accounts.push({ kind: a.kind as CleanupAccountKind, name });
    }
    return accounts;
  } catch {
    return null;
  }
}

/**
 * Creates an engagement with its accounts and the full checklist: the
 * default template's steps plus each account's own steps. Admin-only because
 * the template includes admin-only (billing) steps.
 */
export async function createEngagement(_prevState: unknown, formData: FormData) {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") return { error: "Only admins can add engagements." };

  const clientId = String(formData.get("clientId") ?? "");
  const periodLabel = String(formData.get("periodLabel") ?? "").trim();
  const scopeLabel = String(formData.get("scopeLabel") ?? "").trim();
  const periodStart = String(formData.get("periodStart") ?? "") || null;
  const periodEnd = String(formData.get("periodEnd") ?? "") || null;
  const assignedStaffId = String(formData.get("assignedStaffId") ?? "") || null;
  const accounts = parseAccounts(String(formData.get("accounts") ?? "[]"));

  if (!clientId) return { error: "Pick a client." };
  if (!periodLabel) return { error: "Enter a year or period label, like FY2026." };
  if (!accounts) return { error: "One of the accounts has an invalid type." };

  const supabase = await createClient();

  const { data: last } = await supabase
    .from("cleanup_engagements")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();

  const { data: engagement, error } = await supabase
    .from("cleanup_engagements")
    .insert({
      client_id: clientId,
      period_label: periodLabel,
      scope_label: scopeLabel,
      period_start: periodStart,
      period_end: periodEnd,
      assigned_staff_id: assignedStaffId,
      sort_order: (last?.sort_order ?? 0) + 10,
    })
    .select("id")
    .single<{ id: string }>();
  if (error || !engagement) return { error: error?.message ?? "Couldn't create the engagement." };

  async function undo(message: string) {
    await supabase.from("cleanup_engagements").delete().eq("id", engagement!.id);
    return { error: message };
  }

  const sources = await loadStampSources(supabase);

  let createdAccounts: { id: string; kind: CleanupAccountKind }[] = [];
  if (accounts.length > 0) {
    const { data, error: accountError } = await supabase
      .from("cleanup_engagement_accounts")
      .insert(accounts.map((a, i) => ({ engagement_id: engagement.id, kind: a.kind, name: a.name, sort_order: (i + 1) * 10 })))
      .select("id, kind, sort_order")
      .returns<{ id: string; kind: CleanupAccountKind; sort_order: number }[]>();
    if (accountError || !data) return undo(accountError?.message ?? "Couldn't add the accounts.");
    createdAccounts = data.sort((a, b) => a.sort_order - b.sort_order);
  }

  const items = [
    ...generalItems(engagement.id, sources),
    ...createdAccounts.flatMap((a, i) => accountItems(engagement.id, a, i + 1, sources)),
  ];
  if (items.length > 0) {
    const { error: itemsError } = await supabase.from("cleanup_checklist_items").insert(items);
    if (itemsError) return undo(itemsError.message);
  }

  revalidatePath("/cleanup-ops");
  redirect(`/cleanup-ops/${engagement.id}`);
}

/** Adds one account to an existing engagement along with its steps. */
export async function addAccount(
  engagementId: string,
  kind: CleanupAccountKind,
  name: string,
): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff || !canAccess(access, "cleanup_ops")) return { error: "Forbidden" };
  if (!VALID_KINDS.has(kind)) return { error: "Pick an account type." };
  if (!name.trim()) return { error: "Enter the account name." };

  const supabase = await createClient();

  const { data: last } = await supabase
    .from("cleanup_engagement_accounts")
    .select("sort_order")
    .eq("engagement_id", engagementId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();
  const sortOrder = (last?.sort_order ?? 0) + 10;

  const { data: account, error } = await supabase
    .from("cleanup_engagement_accounts")
    .insert({ engagement_id: engagementId, kind, name: name.trim(), sort_order: sortOrder })
    .select("id, kind")
    .single<{ id: string; kind: CleanupAccountKind }>();
  if (error || !account) return { error: error?.message ?? "Couldn't add the account." };

  const sources = await loadStampSources(supabase);
  const items = accountItems(engagementId, account, sortOrder / 10, sources);
  if (items.length > 0) {
    const { error: itemsError } = await supabase.from("cleanup_checklist_items").insert(items);
    if (itemsError) {
      await supabase.from("cleanup_engagement_accounts").delete().eq("id", account.id);
      return { error: itemsError.message };
    }
  }

  revalidatePath(`/cleanup-ops/${engagementId}`);
  revalidatePath("/cleanup-ops");
  return {};
}

/**
 * Permanently deletes an engagement with its accounts and checklist steps.
 * Hours logged on it are either deleted too, or kept on the timesheets with
 * the engagement tag removed. A locked pay period blocks changes to its
 * hours, which blocks the delete too (unlock the period first).
 */
export async function deleteEngagement(engagementId: string, deleteHours: boolean): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") return { error: "Only admins can delete engagements." };

  const supabase = await createClient();

  if (deleteHours) {
    const { error } = await supabase.from("time_entries").delete().eq("engagement_id", engagementId);
    if (error) return { error: error.message };
  }

  const { error } = await supabase.from("cleanup_engagements").delete().eq("id", engagementId);
  if (error) return { error: error.message };

  revalidatePath("/cleanup-ops");
  revalidatePath("/timesheet");
  redirect("/cleanup-ops");
}
