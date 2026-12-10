import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const jds = "1669ffd7-ec24-4312-bf30-957ba3bf3cc0";
// New Monthly Bookkeeping section, right under Weekly Bookkeeping
const ex = await db.from("close_categories").select("id").eq("name", "Monthly Bookkeeping");
if (!ex.data?.length) await db.from("close_categories").insert({ name: "Monthly Bookkeeping", sort_order: 8, sort_start: 915, due_basis: "close" });
for (const [n, o] of [["Weekly Bookkeeping", 7], ["Monthly Bookkeeping", 8], ["Transaction Review & Reconciliation", 9], ["Final Review", 10], ["Intake", 11], ["Pre-Close", 20]]) await db.from("close_categories").update({ sort_order: o }).eq("name", n);
// JDS: the tasks in Weekly Bookkeeping move to Monthly Bookkeeping
const closeIds = (await db.from("client_closes").select("id").eq("client_id", jds)).data.map((x) => x.id);
const a = await db.from("client_close_extra_tasks").update({ phase: "Monthly Bookkeeping" }).eq("client_id", jds).eq("phase", "Weekly Bookkeeping");
const b = await db.from("close_checklist_items").update({ phase: "Monthly Bookkeeping" }).in("close_id", closeIds).eq("phase", "Weekly Bookkeeping");
console.log("jds moved", a.error?.message ?? "ok", b.error?.message ?? "ok");
// Weekly Bookkeeping starts as "not relevant" for every close-tracker client with no tasks in it
const { data: clients } = await db.from("clients").select("id").eq("in_close_tracker", true);
const { data: used } = await db.from("client_close_extra_tasks").select("client_id").eq("phase", "Weekly Bookkeeping").eq("active", true);
const usedSet = new Set((used ?? []).map((u) => u.client_id));
const rows = (clients ?? []).filter((c) => !usedSet.has(c.id)).map((c) => ({ client_id: c.id, category: "Weekly Bookkeeping" }));
const r = await db.from("client_category_skips").upsert(rows, { onConflict: "client_id,category" });
console.log("weekly marked not relevant for", rows.length, "clients", r.error?.message ?? "ok");
const c = await db.from("close_categories").select("name, sort_order").order("sort_order"); console.log(c.data.map((x) => x.sort_order + " " + x.name).join("\n"));
