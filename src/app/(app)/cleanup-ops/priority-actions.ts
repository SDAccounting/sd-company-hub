"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

interface ColumnUpdate {
  staffId: string | null; // null = the Unassigned column
  ids: string[]; // engagement ids, top to bottom
}

/**
 * Saves a drag-and-drop result. Each listed column is rewritten: every
 * engagement in it is assigned to that person (or unassigned) and given its
 * position as the priority (1 = do first). Admin only.
 */
export async function savePriorities(columns: ColumnUpdate[]): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") return { error: "Only admins can set priorities." };

  const supabase = await createClient();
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
