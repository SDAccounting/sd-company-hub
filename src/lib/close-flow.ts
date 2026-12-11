import type { SupabaseClient } from "@supabase/supabase-js";
import { RECON_PHASE } from "@/lib/close-schedule";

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

/** The prompt the staff member runs in Claude: the month-end review, which includes the transaction checks and the client's saved profile. */
export function clientReviewSkill(displayName: string, override?: string | null): string {
  if (override && override.trim()) return override.trim();
  const slug = displayName.toLowerCase().replace(/&/g, " and ").replace(/\b(inc|ltd|limited|corp|corporation|co)\b\.?/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return "month-end-review-" + slug;
}

export function monthlyReviewLink(clientName: string, monthLabel: string, clientSkill: string): string {
  const prompt = `Use the month-end-review skill for ${clientName}, ${monthLabel} close. Also load this client's own skill, ${clientSkill}, if it is installed; if it isn't, treat this as a first run and create it at the end.`;
  return "https://claude.ai/new?q=" + encodeURIComponent(prompt);
}
