"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { payPeriodFor, todayISO, addDaysISO } from "@/lib/timesheet";
import { payAnchor } from "@/lib/pay-anchor";

/**
 * The signed-in person confirms their hours for the pay period containing
 * `dateInPeriod`. The total is recorded at the moment of signing, and from then
 * on the database refuses changes to their entries in that period.
 */
export async function signOffPeriod(dateInPeriod: string): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const supabase = await createClient();

  const period = payPeriodFor(dateInPeriod, await payAnchor(supabase));
  // Sign-off opens on the Friday before the period ends (period ends on a Sunday in practice).
  if (todayISO() < addDaysISO(period.end, -2)) {
    return { error: "You can sign off once the last working day of the pay period is here." };
  }

  const { data: entries, error: readError } = await supabase
    .from("time_entries")
    .select("hours")
    .eq("staff_id", access.staff.id)
    .gte("entry_date", period.start)
    .lte("entry_date", period.end);
  if (readError) return { error: readError.message };
  const total = (entries ?? []).reduce((t, e) => t + Number(e.hours), 0);

  const { error } = await supabase.from("timesheet_signoffs").insert({
    staff_id: access.staff.id,
    period_start: period.start,
    period_end: period.end,
    total_hours: total,
  });
  if (error) {
    return { error: /duplicate|unique/i.test(error.message) ? "You've already signed off on this pay period." : error.message };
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
