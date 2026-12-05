// Loads the approved rows of the proposed-client-tasks CSV into client_close_extra_tasks.
// Rows marked N are skipped; blank or Y are loaded. Safe to re-run (skips tasks already there).
//   node --env-file=.env.local scripts/load-proposed-tasks.mjs <csv> [--commit]
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
const COMMIT = process.argv.includes("--commit");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const [, ...lines] = parseCsv(readFileSync(process.argv[2], "utf8").replace(/^﻿/, "")).filter((r) => r.length > 1);
const { data: clients } = await db.from("clients").select("id, display_name");
const { data: existing } = await db.from("client_close_extra_tasks").select("client_id, title");
const have = new Set(existing.map((e) => `${e.client_id}|${e.title}`));
const nextOrder = new Map();
let added = 0, skipped = 0, missing = new Set();
for (const [client, title, frequency, months, , approve] of lines) {
  if (/^n/i.test(approve.trim())) { skipped++; continue; }
  const c = clients.find((x) => x.display_name === client);
  if (!c) { missing.add(client); continue; }
  if (have.has(`${c.id}|${title}`)) continue;
  const n = (nextOrder.get(c.id) ?? 900) + 10; nextOrder.set(c.id, n);
  const only = months.trim() ? months.trim().split(/\s+/).map(Number) : null;
  const row = { client_id: c.id, phase: "Additional Items", title, sort_order: n, frequency, only_months: frequency === "monthly" ? null : only, active: true };
  if (COMMIT) { const { error } = await db.from("client_close_extra_tasks").insert(row); if (error) { console.log("ERR", client, title, error.message); continue; } }
  added++;
}
console.log(COMMIT ? "added" : "would add", added, "| skipped (N):", skipped, "| clients not found:", [...missing].join("; ") || "none");
