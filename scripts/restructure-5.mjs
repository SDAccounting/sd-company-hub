import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const TABLES = ["close_checklist_template_items", "client_close_extra_tasks", "close_checklist_items"];
const moves = [["Intake", "Monthly Bookkeeping"], ["Pre-Close", "Monthly Bookkeeping"], ["Wrap-up", "Final Review"]];
for (const [from, to] of moves) for (const t of TABLES) { const r = await db.from(t).update({ phase: to }).eq("phase", from); if (r.error) throw new Error(t + ": " + r.error.message); }
for (const n of ["Intake", "Pre-Close", "Wrap-up"]) { const r = await db.from("close_categories").delete().eq("name", n); console.log("drop", n, r.error?.message ?? "ok"); }
// Intake steps now sort ahead of the rest of Monthly Bookkeeping, and Wrap-up steps come last in Final Review
await db.from("close_categories").update({ sort_order: 11 }).eq("name", "Additional Items");
const c = await db.from("close_categories").select("name, sort_order").order("sort_order"); console.log(c.data.map((x) => x.sort_order + " " + x.name).join("\n"));
