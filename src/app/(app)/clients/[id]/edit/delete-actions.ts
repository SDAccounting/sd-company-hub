"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

/**
 * Permanently deletes a client and everything hung off it (hours logged to the
 * client, tasks, closes, remittance schedule and history, accounts). Admin only,
 * and the name has to be typed to confirm. Cleanup engagements must be deleted
 * first, which keeps a real engagement from vanishing by accident.
 */
export async function deleteClient(clientId: string, typedName: string): Promise<{ error: string }> {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") return { error: "Only an admin can delete a client." };

  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("display_name").eq("id", clientId).maybeSingle<{ display_name: string }>();
  if (!client) return { error: "That client no longer exists." };
  if (typedName.trim() !== client.display_name) return { error: "The name you typed doesn't match, so nothing was deleted." };

  const { count: engagements } = await supabase.from("cleanup_engagements").select("*", { count: "exact", head: true }).eq("client_id", clientId);
  if (engagements) {
    return { error: `This client has ${engagements} cleanup engagement${engagements === 1 ? "" : "s"}. Delete ${engagements === 1 ? "it" : "them"} first (Cleanup Ops), then come back.` };
  }

  const { data: deleted, error } = await supabase.from("clients").delete().eq("id", clientId).select("id");
  if (error) {
    return {
      error: /locked|signed off/i.test(error.message)
        ? "Some of this client's hours are in a locked or signed-off pay period, so it can't be deleted. Reopen that period first, or mark the client inactive instead."
        : `Couldn't delete: ${error.message}`,
    };
  }
  if (!deleted || deleted.length === 0) return { error: "Nothing was deleted. You may not have permission." };

  revalidatePath("/clients");
  revalidatePath("/tax-remittance");
  redirect("/clients");
}
