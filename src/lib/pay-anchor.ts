import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_PAY_ANCHOR } from "@/lib/timesheet";

/** The start of the most recently locked pay period, which anchors the 14-day blocks. */
export async function payAnchor(supabase: SupabaseClient): Promise<string> {
  const { data } = await supabase
    .from("timesheet_locks")
    .select("period_start")
    .order("period_start", { ascending: false })
    .limit(1)
    .maybeSingle<{ period_start: string }>();
  return data?.period_start ?? DEFAULT_PAY_ANCHOR;
}
