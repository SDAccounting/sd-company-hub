import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
for (const t of ["close_checklist_template_items", "client_close_extra_tasks", "close_checklist_items"]) {
  const r = await db.from(t).update({ phase: "Tax Prep & Payment" }).eq("phase", "Year End"); if (r.error) throw new Error(r.error.message);
}
await db.from("close_categories").delete().eq("name", "Year End");
const order = [["Tax Prep & Payment", 5], ["Payroll", 6], ["Transaction Review & Reconciliation", 7], ["Final Review", 8], ["Weekly Bookkeeping", 9]];
for (const [n, o] of order) await db.from("close_categories").update({ sort_order: o }).eq("name", n);
const c = await db.from("close_categories").select("name, sort_order").order("sort_order"); console.log(c.data.map((x) => x.sort_order + " " + x.name).join("\n"));
