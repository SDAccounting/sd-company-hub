"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";

interface ColumnUpdate {
  staffId: string | null; // null = the Unassigned column
  ids: string[]; // engagement ids, top to bottom
}

/**
 * Saves a drag-and-drop result. Each listed column is rewritten: every
 * engagement in it is assigned to that person (or unassigned) and given its
 * position as the priority (1 = do first). Admins can also reassign between
 * people; everyone else can only reorder the years assigned to them.
 */
export async function savePriorities(columns: ColumnUpdate[]): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff || !canAccess(access, "cleanup_ops")) return { error: "You don't have access to Cleanup Ops." };

  const supabase = await createClient();

  if (access.staff.role !== "admin") {
    const mine = columns.find((c) => c.staffId === access.staff!.id);
    if (!mine || columns.length !== 1) return { error: "You can only reorder your own priorities." };
    // Only the order changes; ownership stays put. RLS limits this to years assigned to you.
    for (const [index, id] of mine.ids.entries()) {
      const { data, error } = await supabase
        .from("cleanup_engagements")
        .update({ priority: index + 1 })
        .eq("id", id)
        .eq("assigned_staff_id", access.staff.id)
        .select("id");
      if (error) return { error: error.message };
      if (!data || data.length === 0) return { error: "One of those years isn't assigned to you." };
    }
    revalidatePath("/cleanup-ops");
    revalidatePath("/cleanup-ops/priorities");
    return {};
  }

  for (const col of columns) {
    for (const [index, id] of col.ids.entries()) {
      const { error } = await supabase
        .from("cleanup_engagements")
        .update({ assigned_staff_id: col.staffId, priority: col.staffId ? index + 1 : null })
        .eq("id", id);
      if (error) return { error: error.message };
    }
  }

  revalidatePath("/cleanup-ops");
  revalidatePath("/cleanup-ops/priorities");
  return {};
}
