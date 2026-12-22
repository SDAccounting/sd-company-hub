import type { SupabaseClient } from "@supabase/supabase-js";
import { RECON_PHASE } from "@/lib/close-schedule";
import { claudeFolderNote } from "@/lib/claude-folder";

/**
 * Categories that stay open after the bookkeeping is done: payroll and tax payments finish late in the month,
 * transaction review is what the monthly review produces, and final review is the last look.
 * Everything else being ticked is what marks the month-end box and starts the monthly review.
 */
export const REVIEW_EXCLUDED_PHASES = new Set<string>(["Payroll", "Tax Prep & Payment", RECON_PHASE, "Final Review"]);

export function readyForReview(items: { phase: string; is_done: boolean }[], skipped: Set<string>): boolean {
  const counted = items.filter((i) => !REVIEW_EXCLUDED_PHASES.has(i.phase) && !skipped.has(i.phase));
  return counted.length > 0 && counted.every((i) => i.is_done);
}

export const LOCKED_MESSAGE = "This month is closed. An admin can reopen it to make changes.";

/** A close is locked (read-only) once every step is done and it has been marked done. */
export async function closeIsLocked(supabase: SupabaseClient, closeId: string): Promise<boolean> {
  const { data } = await supabase.from("client_closes").select("status").eq("id", closeId).maybeSingle();
  return data?.status === "done";
}

/**
 * The request the staff member sends to Claude: the month-end review, pointing at the client's Claude folder.
 * Clients without a folder send the profile saved in the Hub, when there is one.
 */
export function buildReviewPrompt(clientName: string, monthLabel: string, profile: string | null | undefined, folderUrl: string | null | undefined): string {
  const head = `Use the month-end-review skill for ${clientName}, ${monthLabel} close.`;
  const folder = claudeFolderNote(folderUrl);
  if (folder) return head + folder;
  const p = (profile ?? "").trim();
  if (!p) return head + " There is no saved client profile yet, so this is a first run. At the end, write the client profile as plain text I can paste into the Company Hub.";
  return head + " This is the client's saved profile from the Company Hub; apply it for the whole run:\n\n" + p;
}
