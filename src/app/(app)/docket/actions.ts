"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

export type Bucket = "today" | "week" | "future";
const BUCKETS: Bucket[] = ["today", "week", "future"];

export async function addDocketTask(input: {
  text: string;
  bucket: Bucket;
  assigneeId: string;
  source?: "typed" | "voice";
}): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const text = input.text.trim();
  if (!text) return { error: "Type the task first." };
  if (!BUCKETS.includes(input.bucket)) return { error: "Pick when it's due." };

  const supabase = await createClient();
  const kind = /\b(call|phone|ring|voicemail)\b/i.test(text) ? "📞" : /\b(email|reply|respond|inbox)\b/i.test(text) ? "✉️" : "✓";
  const { error } = await supabase.from("docket_tasks").insert({
    assignee_staff_id: input.assigneeId,
    created_by_staff_id: access.staff.id,
    text,
    bucket: input.bucket,
    kind,
    source: input.source ?? "typed",
    unseen: input.assigneeId !== access.staff.id,
  });
  if (error) return { error: error.message };
  revalidatePath("/docket");
  return {};
}

export async function updateDocketTask(
  id: string,
  patch: { done?: boolean; text?: string; bucket?: Bucket },
): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };

  const values: Record<string, unknown> = {};
  if (patch.done !== undefined) {
    values.done = patch.done;
    values.done_at = patch.done ? new Date().toISOString() : null;
  }
  if (patch.text !== undefined) {
    const text = patch.text.trim();
    if (!text) return { error: "A task can't be empty." };
    values.text = text;
  }
  if (patch.bucket !== undefined) {
    if (!BUCKETS.includes(patch.bucket)) return { error: "Unknown column." };
    values.bucket = patch.bucket;
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("docket_tasks").update(values).eq("id", id).select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "You can't change that task." };
  revalidatePath("/docket");
  return {};
}

/** Hands a task to someone else. They get the "new task from you" banner. */
export async function reassignDocketTask(id: string, toId: string): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("docket_tasks")
    .update({
      assignee_staff_id: toId,
      created_by_staff_id: access.staff.id,
      unseen: toId !== access.staff.id,
    })
    .eq("id", id)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "You can't reassign that task." };
  revalidatePath("/docket");
  return {};
}

export async function deleteDocketTask(id: string): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("docket_tasks").delete().eq("id", id).select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "You can't delete that task." };
  revalidatePath("/docket");
  return {};
}

/** The "new task from…" banner: the assignee has seen them. */
export async function markDocketSeen(ids: string[]): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff || ids.length === 0) return {};
  const supabase = await createClient();
  const { error } = await supabase.from("docket_tasks").update({ unseen: false }).in("id", ids).eq("assignee_staff_id", access.staff.id);
  if (error) return { error: error.message };
  revalidatePath("/docket");
  return {};
}
