"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { mondayOf, todayISO, addDaysISO } from "@/lib/timesheet";

/**
 * The signed-in person confirms their hours for the Monday-to-Sunday week containing
 * `dateInWeek`. Opens once the week is over. The total is recorded at the moment of signing,
 * and from then on the database refuses changes to their entries that week.
 */
export async function signOffWeek(dateInWeek: string): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const supabase = await createClient();

  const start = mondayOf(new Date(`${dateInWeek}T00:00:00Z`));
  const end = addDaysISO(start, 6);
  if (todayISO() <= end) return { error: "Sign-off opens once the week is over (from Monday)." };

  const { data: already } = await supabase
    .from("timesheet_signoffs")
    .select("id")
    .eq("staff_id", access.staff.id)
    .lte("period_start", end)
    .gte("period_end", start)
    .limit(1);
  if ((already ?? []).length > 0) return { error: "You've already signed off on this week." };

  const { data: entries, error: readError } = await supabase
    .from("time_entries")
    .select("hours")
    .eq("staff_id", access.staff.id)
    .gte("entry_date", start)
    .lte("entry_date", end);
  if (readError) return { error: readError.message };
  const total = (entries ?? []).reduce((t, e) => t + Number(e.hours), 0);

  const { error } = await supabase.from("timesheet_signoffs").insert({
    staff_id: access.staff.id,
    period_start: start,
    period_end: end,
    total_hours: total,
  });
  if (error) {
    return { error: /duplicate|unique/i.test(error.message) ? "You've already signed off on this week." : error.message };
  }

  revalidatePath("/timesheet");
  revalidatePath("/settings/timesheet-locks");
  return {};
}

/** Admin only: removes a sign-off so the person can correct their hours. */
export async function reopenSignoff(signoffId: string): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") return { error: "Only admins can reopen a sign-off." };
  const supabase = await createClient();
  const { error } = await supabase.from("timesheet_signoffs").delete().eq("id", signoffId);
  if (error) return { error: error.message };
  revalidatePath("/timesheet");
  revalidatePath("/settings/timesheet-locks");
  return {};
}
