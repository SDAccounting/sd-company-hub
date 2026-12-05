// Loads a batch of SOP results: {client: {file, summary, tasks:[[title, frequency, months|null]]}}
// Sets sop_url and sop_content (only if empty) and adds close tasks (skips ones already there).
//   node --env-file=.env.local scripts/load-sop-batch.mjs <batch.json> [--commit]
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
const COMMIT = process.argv.includes("--commit");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = "https://sdaccounting.sharepoint.com/sites/SDAccounting/Shared Documents/Company/SOP/Clients/";
const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const { data: clients } = await db.from("clients").select("id, display_name, sop_url, sop_content");
const { data: existing } = await db.from("client_close_extra_tasks").select("client_id, title, sort_order");
const have = new Set(existing.map((e) => `${e.client_id}|${e.title}`));
let links = 0, notes = 0, tasks = 0;
for (const [name, d] of Object.entries(data)) {
  const c = clients.find((x) => x.display_name === name);
  if (!c) { console.log("NOT FOUND:", name); continue; }
  const patch = {};
  if (!c.sop_url && d.file) { patch.sop_url = BASE + encodeURIComponent(d.file); links++; }
  if (!c.sop_content && d.summary) { patch.sop_content = `Summary of the SOP (Dec 2026). Open the linked SOP for full detail.\n\n${d.summary}`; notes++; }
  if (COMMIT && Object.keys(patch).length) { const { error } = await db.from("clients").update(patch).eq("id", c.id); if (error) console.log("ERR", name, error.message); }
  let order = Math.max(890, ...existing.filter((e) => e.client_id === c.id).map((e) => e.sort_order)) + 10;
  for (const [title, frequency, months] of d.tasks) {
    if (have.has(`${c.id}|${title}`)) continue;
    const row = { client_id: c.id, phase: "Additional Items", title, sort_order: order, frequency, only_months: frequency === "monthly" ? null : months, active: true };
    order += 10;
    if (COMMIT) { const { error } = await db.from("client_close_extra_tasks").insert(row); if (error) { console.log("ERR", name, title, error.message); continue; } }
    tasks++;
  }
}
console.log(COMMIT ? "done" : "dry run", "| links", links, "| notes", notes, "| tasks", tasks);
