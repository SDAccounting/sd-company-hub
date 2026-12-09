"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";

const text = (fd: FormData, k: string, max: number) => String(fd.get(k) ?? "").trim().slice(0, max);

export async function saveTriageSettings(_prev: unknown, formData: FormData): Promise<{ error?: string; success?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const { error } = await supabase.from("docket_triage_settings").upsert(
    {
      staff_id: access.staff.id,
      enabled: formData.get("enabled") === "on",
      vip_list: text(formData, "vip_list", 2000),
      routing_rules: text(formData, "routing_rules", 2000),
      always_needs_me: text(formData, "always_needs_me", 1000),
      always_low: text(formData, "always_low", 1000),
      voice: text(formData, "voice", 120) || "warm, direct, brief",
      sign_off: text(formData, "sign_off", 200),
      make_drafts: formData.get("make_drafts") === "on",
      archive_fyi_low: formData.get("archive_fyi_low") === "on",
      file_sent: formData.get("file_sent") === "on",
      briefing_email: formData.get("briefing_email") === "on",
      label_prefix: text(formData, "label_prefix", 20),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "staff_id" },
  );
  if (error) return { error: error.message };
  revalidatePath("/docket/triage");
  return { success: "Saved. It applies the next time your inbox is checked." };
}
