"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import type { EngagementStatus } from "@/lib/types";

async function requireCleanupAccess() {
  const access = await getStaffAccess();
  if (!access.staff || !canAccess(access, "cleanup_ops")) throw new Error("Forbidden");
  return access.staff;
}

function revalidateEngagement(engagementId: string) {
  revalidatePath("/cleanup-ops");
  revalidatePath(`/cleanup-ops/${engagementId}`);
}

export async function setChecklistDone(itemId: string, engagementId: string, done: boolean) {
  const staff = await requireCleanupAccess();
  const supabase = await createClient();
  const { error } = await supabase
    .from("cleanup_checklist_items")
    .update({
      is_done: done,
      done_by: done ? staff.id : null,
      done_at: done ? new Date().toISOString() : null,
      ...(done ? { is_blocked: false } : {}),
    })
    .eq("id", itemId);
  if (error) return { error: error.message };
  revalidateEngagement(engagementId);
  return {};
}

export async function setChecklistBlocked(itemId: string, engagementId: string, blocked: boolean) {
  await requireCleanupAccess();
  const supabase = await createClient();
  const { error } = await supabase.from("cleanup_checklist_items").update({ is_blocked: blocked }).eq("id", itemId);
  if (error) return { error: error.message };
  revalidateEngagement(engagementId);
  return {};
}

export async function setChecklistNote(itemId: string, engagementId: string, note: string) {
  await requireCleanupAccess();
  const supabase = await createClient();
  const { error } = await supabase
    .from("cleanup_checklist_items")
    .update({ note: note.trim() || null })
    .eq("id", itemId);
  if (error) return { error: error.message };
  revalidateEngagement(engagementId);
  return {};
}

export async function addChecklistStep(
  engagementId: string,
  phase: string,
  title: string,
): Promise<{ error?: string }> {
  await requireCleanupAccess();
  if (!title.trim()) return { error: "Enter a step name." };
  const supabase = await createClient();

  const { data: last } = await supabase
    .from("cleanup_checklist_items")
    .select("sort_order")
    .eq("engagement_id", engagementId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();

  const { error } = await supabase.from("cleanup_checklist_items").insert({
    engagement_id: engagementId,
    phase,
    title: title.trim(),
    sort_order: (last?.sort_order ?? 0) + 1,
  });
  if (error) return { error: error.message };
  revalidateEngagement(engagementId);
  return {};
}

export async function deleteWorkLogEntry(entryId: string, engagementId: string): Promise<{ error?: string }> {
  await requireCleanupAccess();
  const supabase = await createClient();
  const { error } = await supabase.from("time_entries").delete().eq("id", entryId);
  if (error) return { error: error.message };
  revalidateEngagement(engagementId);
  revalidatePath("/timesheet");
  return {};
}

export async function updateWorkLogNote(
  entryId: string,
  engagementId: string,
  note: string,
): Promise<{ error?: string }> {
  await requireCleanupAccess();
  const supabase = await createClient();
  // RLS limits this to the owner or an admin; the timesheet lock trigger blocks it once the week is signed off.
  const { data, error } = await supabase
    .from("time_entries")
    .update({ note: note.trim() || null })
    .eq("id", entryId)
    .select("id");
  if (error) {
    return {
      error: /lock|sign/i.test(error.message)
        ? "This week has been signed off, so the note is locked. Ask Brad to reopen it."
        : error.message,
    };
  }
  if (!data || data.length === 0) return { error: "You can only edit your own notes." };
  revalidateEngagement(engagementId);
  revalidatePath("/cleanup-ops/hours");
  revalidatePath("/timesheet");
  return {};
}

export async function setEngagementStatus(engagementId: string, status: EngagementStatus) {
  await requireCleanupAccess();
  const supabase = await createClient();
  const today = new Date().toISOString().slice(0, 10);

  const { data: current } = await supabase
    .from("cleanup_engagements")
    .select("work_started_on")
    .eq("id", engagementId)
    .maybeSingle<{ work_started_on: string | null }>();

  const patch: Record<string, unknown> = { status };
  if (status === "in_progress" && !current?.work_started_on) patch.work_started_on = today;
  patch.work_completed_on = status === "complete" ? today : null;

  const { error } = await supabase.from("cleanup_engagements").update(patch).eq("id", engagementId);
  if (error) return { error: error.message };
  revalidateEngagement(engagementId);
  return {};
}

export async function setEngagementAssignee(engagementId: string, staffId: string | null) {
  await requireCleanupAccess();
  const supabase = await createClient();
  const { error } = await supabase
    .from("cleanup_engagements")
    .update({ assigned_staff_id: staffId, priority: null })
    .eq("id", engagementId);
  if (error) return { error: error.message };
  revalidateEngagement(engagementId);
  return {};
}

/**
 * Swaps a step with its visible neighbour (up or down) so the checklist order
 * can be rearranged, like the old tracker's drag handles.
 */
export async function moveStep(
  itemId: string,
  otherId: string,
  engagementId: string,
  direction: "up" | "down",
): Promise<{ error?: string }> {
  await requireCleanupAccess();
  const supabase = await createClient();

  const { data: rows } = await supabase
    .from("cleanup_checklist_items")
    .select("id, sort_order")
    .in("id", [itemId, otherId])
    .returns<{ id: string; sort_order: number }[]>();
  const a = rows?.find((r) => r.id === itemId);
  const b = rows?.find((r) => r.id === otherId);
  if (!a || !b) return { error: "Couldn't find those steps." };

  // Equal sort orders (it happens) can't be swapped, so nudge past the neighbour.
  const tie = a.sort_order === b.sort_order;
  const aNext = tie ? b.sort_order + (direction === "up" ? -1 : 1) : b.sort_order;
  const bNext = tie ? b.sort_order : a.sort_order;

  const first = await supabase.from("cleanup_checklist_items").update({ sort_order: aNext }).eq("id", itemId);
  if (first.error) return { error: first.error.message };
  const second = await supabase.from("cleanup_checklist_items").update({ sort_order: bNext }).eq("id", otherId);
  if (second.error) return { error: second.error.message };

  revalidateEngagement(engagementId);
  return {};
}
