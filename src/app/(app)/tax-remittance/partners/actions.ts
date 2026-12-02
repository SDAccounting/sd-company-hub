"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

export async function savePartner(
  staffId: string,
  kind: "reviewer" | "approver",
  partnerId: string,
): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") return { error: "Only an admin can change the partners chart." };
  if (partnerId === staffId) return { error: "Pick someone other than the person themselves." };

  const supabase = await createClient();
  const column = kind === "reviewer" ? "reviewer_staff_id" : "final_approver_staff_id";
  const { error } = await supabase
    .from("remit_partners")
    .upsert({ staff_id: staffId, [column]: partnerId || null, updated_at: new Date().toISOString() }, { onConflict: "staff_id" });
  if (error) return { error: error.message };

  await supabase.from("remit_audit_log").insert({
    staff_id: access.staff.id,
    staff_name: access.staff.full_name,
    action: "Partner updated",
    detail: `${kind} for staff ${staffId} set to ${partnerId || "(none)"}`,
  });
  revalidatePath("/tax-remittance/partners");
  return {};
}
