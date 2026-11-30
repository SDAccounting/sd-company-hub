"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStaffAccess } from "@/lib/access";
import { sendWelcomeEmail } from "@/lib/welcome-email";
import type { StaffRole } from "@/lib/types";

async function requireAdmin() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") {
    throw new Error("Forbidden");
  }
  return access.staff;
}

export async function addStaffMember(_prevState: unknown, formData: FormData) {
  await requireAdmin();

  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const role = String(formData.get("role") ?? "staff") as StaffRole;

  if (!fullName || !email) {
    return { error: "Enter a name and email." };
  }

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: { full_name: fullName, must_change_password: true },
  });
  if (error || !data.user) {
    return { error: error?.message ?? "Couldn't create the auth account." };
  }

  const supabase = await createClient();
  const { error: insertError } = await supabase.from("staff").insert({
    auth_user_id: data.user.id,
    full_name: fullName,
    email,
    role,
  });
  if (insertError) {
    await admin.auth.admin.deleteUser(data.user.id);
    return { error: insertError.message };
  }

  const sent = await sendWelcomeEmail(email, fullName);
  revalidatePath("/settings/staff");
  return sent.ok
    ? { success: `Added ${fullName} and emailed a welcome message to ${email}.` }
    : { success: `Added ${fullName}, but the welcome email didn't go out: ${sent.error}` };
}

export async function resendWelcomeEmail(staffId: string): Promise<{ message: string }> {
  await requireAdmin();
  const { data: person } = await createAdminClient()
    .from("staff")
    .select("full_name, email")
    .eq("id", staffId)
    .maybeSingle();
  if (!person?.email) return { message: "No email on file for this person." };
  const sent = await sendWelcomeEmail(person.email, person.full_name);
  return { message: sent.ok ? `Welcome email sent to ${person.email}.` : sent.error };
}

export async function setStaffActive(staffId: string, active: boolean) {
  await requireAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("staff").update({ active }).eq("id", staffId);
  if (error) throw new Error(error.message);
  revalidatePath("/settings/staff");
}

export async function setStaffRole(staffId: string, role: StaffRole) {
  const admin = await requireAdmin();
  if (admin.id === staffId && role !== "admin") {
    throw new Error("You can't demote your own account");
  }
  const supabase = await createClient();
  const { error } = await supabase.from("staff").update({ role }).eq("id", staffId);
  if (error) throw new Error(error.message);
  revalidatePath("/settings/staff");
}
