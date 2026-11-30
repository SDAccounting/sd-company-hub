"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

async function requireAdmin() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") throw new Error("Forbidden");
}

export async function addHoliday(_prev: unknown, formData: FormData) {
  await requireAdmin();
  const date = String(formData.get("date") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name) return { error: "Enter a date and a name." };

  const supabase = await createClient();
  const { error } = await supabase.from("stat_holidays").upsert({ holiday_date: date, name });
  if (error) return { error: error.message };
  revalidatePath("/settings/holidays");
  revalidatePath("/timesheet");
  return { success: `Added ${name}.` };
}

export async function deleteHoliday(date: string): Promise<{ error?: string }> {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("stat_holidays").delete().eq("holiday_date", date);
  if (error) return { error: error.message };
  revalidatePath("/settings/holidays");
  revalidatePath("/timesheet");
  return {};
}
