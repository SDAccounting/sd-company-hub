"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

function matchRow(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query: any,
  clientId: string | null,
  categoryId: string | null,
  engagementId: string | null,
) {
  let q = clientId === null ? query.is("client_id", null) : query.eq("client_id", clientId);
  q = categoryId === null ? q.is("category_id", null) : q.eq("category_id", categoryId);
  return engagementId === null ? q.is("engagement_id", null) : q.eq("engagement_id", engagementId);
}

/** Whose timesheet to change: your own, or (admins only) the person named. Null = not allowed. */
function targetStaff(me: { id: string; role: string }, forStaffId?: string | null): string | null {
  if (!forStaffId || forStaffId === me.id) return me.id;
  return me.role === "admin" ? forStaffId : null;
}

function revalidateAround(clientId: string | null, engagementId: string | null) {
  revalidatePath("/timesheet");
  if (clientId) revalidatePath(`/clients/${clientId}`);
  if (engagementId) revalidatePath(`/cleanup-ops/${engagementId}`);
}

/**
 * Creates or updates the one entry for (this staff member, client, category,
 * engagement, date) — the natural key a single grid cell / quick-add / note
 * edit / cleanup-tracker hours form maps to. Omitted fields (hours, note)
 * keep their existing value; a brand-new row defaults hours to 0 so a
 * quick-add with no hours yet still creates a visible row.
 */
export async function logTime(input: {
  clientId: string | null;
  categoryId: string | null;
  engagementId?: string | null;
  entryDate: string;
  hours?: number;
  note?: string | null;
  /** Admins only: edit this person's timesheet instead of your own. */
  forStaffId?: string | null;
}): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) throw new Error("Not signed in");
  const targetId = targetStaff(access.staff, input.forStaffId);
  if (!targetId) return { error: "Only admins can edit someone else's timesheet." };
  const supabase = await createClient();
  const engagementId = input.engagementId ?? null;

  if ((input.hours ?? 0) > 0) {
    const { data: holiday } = await supabase
      .from("stat_holidays")
      .select("name")
      .eq("holiday_date", input.entryDate)
      .maybeSingle<{ name: string }>();
    if (holiday) return { error: `${input.entryDate} is a statutory holiday (${holiday.name}), so hours can't be logged on it.` };
  }

  const existingResult = await matchRow(
    supabase.from("time_entries").select("id").eq("staff_id", targetId).eq("entry_date", input.entryDate),
    input.clientId,
    input.categoryId,
    engagementId,
  ).maybeSingle();
  const existing = existingResult.data as { id: string } | null;

  let error: { message: string } | null = null;
  if (existing) {
    const patch: Record<string, unknown> = {};
    if (input.hours !== undefined) patch.hours = input.hours;
    if (input.note !== undefined) patch.note = input.note;
    if (Object.keys(patch).length > 0) {
      ({ error } = await supabase.from("time_entries").update(patch).eq("id", existing.id));
    }
  } else {
    ({ error } = await supabase.from("time_entries").insert({
      staff_id: targetId,
      client_id: input.clientId,
      category_id: input.categoryId,
      engagement_id: engagementId,
      entry_date: input.entryDate,
      hours: input.hours ?? 0,
      note: input.note ?? null,
    }));
  }

  if (error) return { error: error.message };

  revalidateAround(input.clientId, engagementId);
  return {};
}

export async function deleteRow(
  clientId: string | null,
  categoryId: string | null,
  engagementId: string | null,
  mondayISO: string,
  forStaffId?: string | null,
): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) throw new Error("Not signed in");
  const targetId = targetStaff(access.staff, forStaffId);
  if (!targetId) return { error: "Only admins can edit someone else's timesheet." };
  const supabase = await createClient();

  const weekEnd = new Date(mondayISO);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);

  const { error } = await matchRow(
    supabase
      .from("time_entries")
      .delete()
      .eq("staff_id", targetId)
      .gte("entry_date", mondayISO)
      .lte("entry_date", weekEnd.toISOString().slice(0, 10)),
    clientId,
    categoryId,
    engagementId,
  );

  if (error) return { error: error.message as string };

  revalidateAround(clientId, engagementId);
  return {};
}
