import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const TABLES = ["close_checklist_template_items", "client_close_extra_tasks", "close_checklist_items"];
const MERGED = "Transaction Review & Reconciliation";
async function repoint(from, to) {
  for (const t of TABLES) { const r = await db.from(t).update({ phase: to }).eq("phase", from); if (r.error) throw new Error(t + ": " + r.error.message); }
}
// Transaction Review + Account Reconciliation -> one category
await db.from("close_categories").update({ name: MERGED }).eq("name", "Transaction Review");
await repoint("Transaction Review", MERGED);
await repoint("Account Reconciliation", MERGED);
await repoint("Payee/Entity Review", MERGED);
// Tax Prep & Payment absorbs Tax & Filings and General (year end), and sits at the top
await repoint("Tax & Filings", "Tax Prep & Payment");
await repoint("General", "Tax Prep & Payment");
await db.from("close_categories").update({ sort_order: 5 }).eq("name", "Tax Prep & Payment");
// Weekly payroll goes to Payroll (its own category)
const p = await db.from("client_close_extra_tasks").update({ phase: "Payroll" }).eq("phase", "Weekly Bookkeeping").eq("title", "Payroll");
console.log("payroll moved", p.error?.message ?? "ok");
for (const n of ["Account Reconciliation", "Tax & Filings", "General"]) { const r = await db.from("close_categories").delete().eq("name", n); console.log("drop", n, r.error?.message ?? "ok"); }
const c = await db.from("close_categories").select("name, sort_order").order("sort_order"); console.log(c.data.map((x) => x.sort_order + " " + x.name).join("\n"));
