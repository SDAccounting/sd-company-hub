import type { SupabaseClient } from "@supabase/supabase-js";

/** Active staff for assignment dropdowns (test accounts left out). */
export async function staffPeople(supabase: SupabaseClient): Promise<{ id: string; name: string }[]> {
  const { data } = await supabase.from("staff").select("id, full_name").eq("active", true).order("full_name");
  return (data ?? []).filter((s: { full_name: string }) => !/\(test\)/i.test(s.full_name)).map((s: { id: string; full_name: string }) => ({ id: s.id, name: s.full_name }));
}
