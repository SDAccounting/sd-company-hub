// Reads each client's SOP "Bank & Credit Cards" sheet (from the text dumps) and fills
// client_financial_accounts: account name, type, last 4, statement day, how the statement arrives.
// These accounts are what the Close Tracker uses to build "Get <account> statement" and
// "Reconcile <account>" steps, so a client with no accounts has none of those steps.
//   node --env-file=.env.local scripts/import-sop-accounts.mjs <dump-dir> [--commit]
import { createClient } from "@supabase/supabase-js";
import { readdirSync, readFileSync } from "node:fs";
const COMMIT = process.argv.includes("--commit");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// SOP file name (without " - SOP") -> Hub display_name, where they differ
const OVERRIDE = {
  "Grade A Sudios": "Grade A Studios",
  "Christmas Décor": "Christmas Decor/NiteTime Decor",
  "Nite Time Décor": "Christmas Decor/NiteTime Decor",
  "SPN Heating": "SPN Heating & Cooling",
  "Bazco Precision": "Bazco Precision -",
  "Bustle & Bloom Landscape": "Bustle and Bloom",
  "Framing Arts": "Framing & Art Centre",
  "Ippolito Hold Co": "Vince Ippolito Holding",
  "The Foundation for Medical Practice Education": "Foundations for Medical Practice & Education",
  "Anchor Construction": "Anchor Construction Inc.",
  "Green Heat Purification": "Green Heat Purification - 2491249",
  "Morosin Controls Inc.": "Morosin Controls Inc. - 1389684",
  "Ruth Victor": "Ruth Victor & Associates",
  "Jeff Robson": "Jeff Robson",
};
const SKIP = new Set(["VidPro", "From Above", "SD_Accounting_Client_SOP_Template", "Ruth Victor - SOP-not this one", "FMPE"]);
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\b(inc|ltd|limited|corp|corporation|co|the)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const SOURCE = (s) => /closed/i.test(s) ? "closed" : /provides|sends|client/i.test(s) && !/code for 2FA/i.test(s) ? "client_sends" : /log in|does not (hold|maintain)|2FA/i.test(s) ? "we_fetch" : /feed/i.test(s) ? "bank_feed" : "other";
const KIND = (t) => /credit|visa|mastercard|amex/i.test(t) ? "credit_card" : /line of credit|loc/i.test(t) ? "loc" : "bank";

const { data: clients } = await db.from("clients").select("id, display_name");
const { data: existing } = await db.from("client_financial_accounts").select("id, client_id, name, last4, sort_order");
const dir = process.argv[2];
const plan = new Map(); // client_id -> rows
const unmatched = [];
for (const f of readdirSync(dir).filter((f) => f.endsWith(".txt"))) {
  const base = f.replace(/\.txt$/, "").replace(/ - SOP$/, "");
  if (SKIP.has(base) || SKIP.has(f.replace(/\.txt$/, ""))) continue;
  const hubName = OVERRIDE[base] ?? base;
  const c = clients.find((x) => x.display_name === hubName) ?? clients.find((x) => norm(x.display_name) === norm(hubName)) ?? clients.find((x) => norm(x.display_name).startsWith(norm(hubName)) || norm(hubName).startsWith(norm(x.display_name)));
  const t = readFileSync(`${dir}/${f}`, "utf8").replace(/&amp;/g, "&");
  const m = t.match(/=== SHEET: Bank & Credit Cards\r?\n([\s\S]*?)(?:=== SHEET|$)/);
  if (!m) continue;
  const lines = m[1].split(/\r?\n/);
  const h = lines.findIndex((l) => l.startsWith("Account Name / Bank"));
  if (h < 0) continue;
  const rows = [];
  for (const l of lines.slice(h + 1)) {
    if (!l.trim() || /^\s*To add more rows/.test(l)) break;
    const cells = l.split(" | ").map((x) => x.trim());
    if (cells.length < 2) continue;
    const [name, type, ...rest] = cells;
    const last4 = (rest.find((x) => /X{3,}\d{3,4}/i.test(x)) ?? "").match(/(\d{3,4})$/)?.[1] ?? null;
    const day = Number((rest.find((x) => /^\d{1,2}(st|nd|rd|th)\b/i.test(x)) ?? "").match(/^\d{1,2}/)?.[0]) || null;
    const srcText = rest.find((x) => /feed|log in|provides|client|master client info|closed|2FA/i.test(x)) ?? "";
    const source = SOURCE(srcText);
    rows.push({ name, kind: KIND(type), last4, statement_day: day && day <= 31 ? day : null, source, notes: srcText && !/^(Auto-Feeds to QBO|Client Provides Statement|We Log In to Bank)$/i.test(srcText) ? srcText : null });
  }
  if (!rows.length) continue;
  if (!c) { unmatched.push(`${base} (${rows.length} accounts)`); continue; }
  plan.set(c.id, [...(plan.get(c.id) ?? []), ...rows.map((r) => ({ ...r, client: c.display_name }))]);
}

let ins = 0, upd = 0;
for (const [clientId, rows] of plan) {
  const have = existing.filter((e) => e.client_id === clientId);
  let order = Math.max(0, ...have.map((e) => e.sort_order)) + 10;
  for (const r of rows) {
    const match = have.find((e) => (r.last4 && (e.last4 === r.last4 || e.name.includes(r.last4))) || norm(e.name) === norm(r.name));
    const active = r.source !== "closed";
    const src = r.source === "closed" ? "other" : r.source;
    if (match) {
      upd++;
      if (COMMIT) await db.from("client_financial_accounts").update({ statement_source: src, ...(r.statement_day ? { statement_day: r.statement_day } : {}), ...(active ? {} : { active: false }) }).eq("id", match.id);
    } else {
      ins++;
      console.log(`  + ${r.client}: ${r.name} [${r.kind}${r.last4 ? " ..." + r.last4 : ""}] ${src}${r.statement_day ? " day " + r.statement_day : ""}${active ? "" : " (inactive)"}`);
      if (COMMIT) {
        const { error } = await db.from("client_financial_accounts").insert({ client_id: clientId, kind: r.kind, name: r.name, last4: r.last4, statement_source: src, statement_day: r.statement_day, active, sort_order: order, notes: r.notes });
        if (error) console.log("  ERR", r.client, r.name, error.message);
      }
      order += 10;
    }
  }
}
console.log(COMMIT ? "inserted" : "would insert", ins, "| updated existing", upd, "| clients", plan.size);
console.log("SOPs with accounts but no Hub client match:", unmatched.join("; ") || "none");
