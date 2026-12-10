import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const MERGED = "Transaction Review & Reconciliation";
// Order: Tax Prep & Payment, Payroll, Year End at the top.
await db.from("close_categories").update({ sort_order: 6 }).eq("name", "Payroll");
const ex = await db.from("close_categories").select("id").eq("name", "Year End");
if (!ex.data?.length) await db.from("close_categories").insert({ name: "Year End", sort_order: 7, sort_start: 940, due_basis: "close" });
for (const t of ["close_checklist_template_items", "client_close_extra_tasks", "close_checklist_items"]) {
  const r = await db.from(t).update({ phase: "Year End" }).eq("phase", "Tax Prep & Payment").eq("title", "Year End"); console.log(t, r.error?.message ?? "ok");
}
// Everything that is "review/fix" sits before the reconciliations (which start at 400).
await db.from("close_checklist_template_items").update({ sort_order: 390 }).eq("phase", MERGED).like("title", "Review and fix%");
const { data: late } = await db.from("client_close_extra_tasks").select("id, sort_order").eq("phase", MERGED).gte("sort_order", 400);
for (const r of late ?? []) await db.from("client_close_extra_tasks").update({ sort_order: 340 + (Math.floor(r.sort_order / 10) % 50) }).eq("id", r.id);
console.log("extras re-ordered:", late?.length ?? 0);
// Reconcile items already on live closes: put the "Review and fix" step first.
const { data: items } = await db.from("close_checklist_items").select("id, checklist").like("title", "Reconcile %").eq("phase", MERGED);
let n = 0;
for (const i of items ?? []) {
  const c = i.checklist; if (!Array.isArray(c) || c.length < 2) continue;
  if (c[0].text === "Reconcile all accounts" && c[1].text.startsWith("Review and fix")) { await db.from("close_checklist_items").update({ checklist: [c[1], c[0], ...c.slice(2)] }).eq("id", i.id); n++; }
}
console.log("live reconcile items reordered:", n);
const c = await db.from("close_categories").select("name, sort_order").order("sort_order"); console.log(c.data.map((x) => x.sort_order + " " + x.name).join("\n"));
