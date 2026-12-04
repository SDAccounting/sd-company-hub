"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

export async function saveWorkSchedule(staffId: string, weeklyHours: number, workdays: number[]): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") return { error: "Only an admin can change work schedules." };
  if (!Number.isFinite(weeklyHours) || weeklyHours < 0 || weeklyHours > 80) return { error: "Weekly hours should be between 0 and 80." };
  const days = [...new Set(workdays)].filter((d) => d >= 1 && d <= 7).sort();
  if (days.length === 0 && weeklyHours > 0) return { error: "Pick at least one working day." };

  const supabase = await createClient();
  const { error } = await supabase.from("staff").update({ weekly_hours: weeklyHours, workdays: days }).eq("id", staffId);
  if (error) return { error: error.message };
  revalidatePath("/settings/work-schedules");
  revalidatePath("/timesheet/report");
  return {};
}
