// Write SOP summaries into clients.sop_content (only where it is empty).
//   node --env-file=.env.local scripts/sop-notes.mjs <summaries.json> [--commit]
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
const COMMIT = process.argv.includes("--commit");
const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: clients } = await db.from("clients").select("id, display_name, sop_content");
for (const [name, text] of Object.entries(data)) {
  const c = clients.find((x) => x.display_name === name);
  if (!c) { console.log("NOT FOUND:", name); continue; }
  if (c.sop_content) { console.log("keep existing notes:", name); continue; }
  const body = `Summary of the SOP (Dec 2026). Open the linked SOP for full detail.\n\n${text}`;
  console.log(COMMIT ? "set" : "would set", name, body.length);
  if (COMMIT) { const { error } = await db.from("clients").update({ sop_content: body }).eq("id", c.id); if (error) console.log("  ERR", error.message); }
}
