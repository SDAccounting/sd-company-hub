// Copies the standalone SD Remittance Dashboard's data into the Hub:
//   - schedules + We Pay / We File flags -> client_tax_accounts
//   - owner / contact / notes             -> clients.remit_*
//   - tracking history                    -> remit_cells (year 2026)
//   - audit log                           -> remit_audit_log
//
// Run migration 0026 first. Dry run by default; add --commit to write.
//
//   node --env-file=.env.local scripts/import-remittances.mjs
//   node --env-file=.env.local scripts/import-remittances.mjs --commit
//
// Reads the old dashboard through its public (read-only) key, set in .env.local
// as REMIT_SOURCE_URL and REMIT_SOURCE_KEY. Safe to re-run: it updates in place.

import { createClient } from "@supabase/supabase-js";

const COMMIT = process.argv.includes("--commit");
const YEAR = 2026;

const srcUrl = process.env.REMIT_SOURCE_URL;
const srcKey = process.env.REMIT_SOURCE_KEY;
if (!srcUrl || !srcKey) {
  console.error("Set REMIT_SOURCE_URL and REMIT_SOURCE_KEY in .env.local (the old dashboard's Supabase URL and public key).");
  process.exit(1);
}
const old = createClient(srcUrl, srcKey, { auth: { persistSession: false } });
const hub = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

// Dashboard key -> Hub tax_type
const TAX = {
  hst: "hst", wsib: "wsib", etd: "payroll_remittance", etd_b: "etd_b", hst_inst: "hst_instalment", pst: "pst",
  eht: "eht", qpp: "qpp", corp: "corporate_instalment", ye: "year_end", t4: "t4", t4a: "t4a", t5: "t5", t5018: "t5018",
};
const CAN_PAY = new Set(["hst", "wsib", "etd", "etd_b", "hst_inst", "pst", "eht", "qpp", "corp"]);
const JANUARY = new Set(["t4", "t4a", "t5", "t5018"]);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Dashboard client name -> Hub display_name, where the names differ materially.
const NAME_OVERRIDES = {
  "A. Joseph Mechanical": "A J Mechanical",
  "Chris Mitchell - 1001210110 ONTARIO INC.": "Chris Mitchell - Roofing",
  "Ippolito Insurance & Financial Services": "Vince Ippolito Insurance & Financial",
  "Pam Rogers": "Rogers Industrial",
  "Nutri-Lawn": "NutriLawn",
  "Still Dynamics - Oakville": "Still Dynamics Classical Osteopathy", // same client, known to the Hub by its osteopathy name
  // "Christmas Decor/NiteTime Decor" is the Hub's merged Christmas + Nite Time client, matched by exact name.
  "Abbey Irrigation": "Abbey Irigation",
  "Catherine A. Haber": "Catherine Haber",
  "DTF Wholesale": "DTF Transfers",
  "Foundation for Medical Practice": "Foundations for Medical Practice & Education",
};
// Not in the Hub yet: created as new clients under the dashboard's own name.
const CREATE_AS_NEW = new Set([
  "Framing & Art Centre", "Love Energy Consultant",
  "Parklane Investments Inc.", "SC Cabinetry", "Trillium Municipal Supplies", "Harb's Family Design Gallery",
]);
// Left behind on purpose.
const SKIP = new Set(["Flood Rescue", "From Above Inc.", "Oakin Insurance", "Nutri-Lawn & Christmas Decor & NiteTime Decor"]);

const norm = (s) =>
  (s ?? "").toLowerCase().replace(/&/g, "and").replace(/\b(inc|incorporated|ltd|limited|corp|corporation|enterprises|the)\b\.?/g, "").replace(/[^a-z0-9]+/g, " ").trim();

async function fetchAll(client, table, order) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from(table).select("*").order(order).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

const [srcClients, srcCells, srcPay, srcAudit] = await Promise.all([
  fetchAll(old, "clients", "name"),
  fetchAll(old, "remittance_state", "id"),
  fetchAll(old, "pay_config", "config_key"),
  fetchAll(old, "audit_log", "id"),
]);
console.log(`Source: ${srcClients.length} clients, ${srcCells.length} cells, ${srcPay.length} pay flags, ${srcAudit.length} audit rows`);

const { data: hubClients } = await hub.from("clients").select("id, display_name, legal_name");
const { data: staffRows } = await hub.from("staff").select("id, full_name, active");

const staffByName = (name) => {
  if (!name) return null;
  const n = name.trim().toLowerCase();
  const hit = (staffRows ?? []).find((s) => s.full_name.toLowerCase() === n) ??
    (staffRows ?? []).find((s) => s.active && s.full_name.toLowerCase().split(/[\s(]/)[0] === n.split(/[\s(]/)[0] && !/test/i.test(s.full_name));
  return hit?.id ?? null;
};

// ---- resolve each dashboard client to a Hub client id ----
const byNorm = new Map();
for (const c of hubClients ?? []) {
  byNorm.set(norm(c.display_name), c.id);
  if (c.legal_name) byNorm.set(norm(c.legal_name), c.id);
}
const idByDashName = new Map();
const toCreate = [];
const unresolved = [];
for (const c of srcClients) {
  if (SKIP.has(c.name)) continue;
  if (CREATE_AS_NEW.has(c.name)) {
    const existing = (hubClients ?? []).find((h) => h.display_name === c.name);
    if (existing) idByDashName.set(c.name, existing.id);
    else toCreate.push(c.name);
    continue;
  }
  const target = NAME_OVERRIDES[c.name] ?? c.name;
  let id = (hubClients ?? []).find((h) => h.display_name === target)?.id ?? byNorm.get(norm(target));
  if (!id) {
    // containment fallback, e.g. "Bazco Precision" vs "Bazco Precision - 10713015"
    const n = norm(target);
    const near = (hubClients ?? []).filter((h) => norm(h.display_name).includes(n) || n.includes(norm(h.display_name)));
    if (near.length === 1) id = near[0].id;
  }
  if (id) idByDashName.set(c.name, id);
  else unresolved.push(c.name);
}
if (unresolved.length) {
  console.error("\nCould not match these dashboard clients to the Hub. Add them to NAME_OVERRIDES / CREATE_AS_NEW / SKIP:");
  for (const n of unresolved) console.error("  - " + n);
  process.exit(1);
}
const hubNameById = new Map((hubClients ?? []).map((h) => [h.id, h.display_name]));
for (const [name, id] of idByDashName) {
  const hubName = hubNameById.get(id);
  if (hubName && hubName !== name) console.log(`  ${name}  ->  ${hubName}`);
}
console.log(`Matched ${idByDashName.size} clients; creating ${toCreate.length}: ${toCreate.join("; ") || "none"}`);

if (COMMIT) {
  for (const name of toCreate) {
    const { data, error } = await hub.from("clients").insert({ legal_name: name, display_name: name, status: "active" }).select("id").single();
    if (error) throw new Error(`create ${name}: ${error.message}`);
    idByDashName.set(name, data.id);
  }
}

// ---- schedules ----
const wePay = new Map(srcPay.filter((r) => r.config_key.split("|").length === 2).map((r) => [r.config_key, r.config_value === "true"]));
const clientFiles = new Map(
  srcPay.filter((r) => r.config_key.endsWith("|nofile")).map((r) => [r.config_key.replace(/\|nofile$/, ""), r.config_value !== "true"]),
);

const meFlags = new Set(srcPay.filter((r) => r.config_value === "true").map((r) => r.config_key));

let scheduleRows = 0;
let clientUpdates = 0;
for (const c of srcClients) {
  const clientId = idByDashName.get(c.name);
  if (!clientId) continue;

  const { data: existing } = COMMIT || !toCreate.includes(c.name)
    ? await hub.from("client_tax_accounts").select("id, tax_type").eq("client_id", clientId)
    : { data: [] };

  for (const [key, tax] of Object.entries(TAX)) {
    let months = Array.isArray(c[key]) ? MONTHS.filter((m) => c[key].includes(m)) : [];
    if (JANUARY.has(key) && months.length) months = ["Jan"];
    if (months.length === 0) continue;
    scheduleRows++;
    if (!COMMIT) continue;

    const frequency = months.length === 12 ? "Monthly" : months.length === 4 ? "Quarterly" : months.length === 1 ? "Annual" : "Custom";
    const values = {
      filing_months: months,
      frequency,
      we_pay: CAN_PAY.has(key) ? wePay.get(`${c.name}|${key}`) ?? false : false,
      we_file: clientFiles.get(`${c.name}|${key}`) ?? true,
    };
    const mine = (existing ?? []).filter((e) => e.tax_type === tax);
    const res = mine.length
      ? await hub.from("client_tax_accounts").update(values).eq("id", mine[0].id)
      : await hub.from("client_tax_accounts").insert({ client_id: clientId, tax_type: tax, ...values });
    if (res.error) throw new Error(`${c.name} ${key}: ${res.error.message}`);
  }

  clientUpdates++;
  // Month-end close settings, kept in the old pay_config as me_* flags.
  const flag = (k) => meFlags.has(`${c.name}|${k}`);
  const meFreq = flag("me_freq_none") ? "none" : flag("me_freq_annual") ? "annual" : flag("me_freq_quarterly") || flag("me_quarterly") ? "quarterly" : "monthly";
  const meAnchor = flag("me_qa_mar") ? 2 : flag("me_qa_feb") ? 1 : flag("me_qa_jan") ? 0 : flag("me_quarterly") ? 2 : 0;
  const meAnnual = MONTHS.find((mo) => flag(`me_am_${mo}`)) ?? null;
  if (COMMIT) {
    const { error } = await hub
      .from("clients")
      .update({
        remit_owner_staff_id: staffByName(c.owner_name || c.staff),
        remit_contact_first: c.contact_first || null,
        remit_notes: c.notes || null,
        month_end_freq: meFreq,
        month_end_anchor: meAnchor,
        month_end_annual_month: meAnnual,
      })
      .eq("id", clientId);
    if (error) throw new Error(`${c.name} details: ${error.message}`);
  }
}
console.log(`Schedules: ${scheduleRows} type rows across ${clientUpdates} clients`);

// ---- tracking history ----
const cellRows = [];
for (const r of srcCells) {
  const clientId = idByDashName.get(r.client_name);
  if (!clientId) continue; // skipped clients
  // A month-end can't be closed before the month has ended; those rows were early ticks, not real closes.
  if (r.field_type === "monthend" && r.filed_date) {
    const monthEnd = new Date(Date.UTC(YEAR, MONTHS.indexOf(r.month) + 1, 0)).toISOString().slice(0, 10);
    if (r.filed_date <= monthEnd) continue;
  }
  cellRows.push({
    client_id: clientId,
    year: YEAR,
    month: r.month,
    field_type: r.field_type,
    prereview_staff_id: staffByName(r.prereview_user),
    filed_date: r.filed_date,
    filed_staff_id: staffByName(r.filed_user),
    paid_date: r.paid_date,
    paid_staff_id: staffByName(r.paid_user),
    notified_date: r.notified_date,
    notified_staff_id: staffByName(r.notified_user),
    reviewed_date: r.reviewed_date,
    reviewed_staff_id: staffByName(r.reviewed_user),
    auto_cleared: [r.filed_user, r.paid_user, r.notified_user, r.reviewed_user].includes("Auto-Cleared"),
    nil_confirmed: !!r.nil_confirmed,
    nil_date: r.nil_date,
    nil_conf_num: r.nil_conf_num,
    nil_staff_id: staffByName(r.nil_user),
    amount: r.amount,
    note: r.note,
    review_email_sent: !!r.review_email_sent,
    approval_email_sent: !!r.approval_email_sent,
    filed_proof: r.filed_proof,
  });
}
console.log(`Tracking cells: ${cellRows.length} of ${srcCells.length} (the rest belong to clients left behind)`);
if (COMMIT) {
  for (let i = 0; i < cellRows.length; i += 200) {
    const { error } = await hub.from("remit_cells").upsert(cellRows.slice(i, i + 200), { onConflict: "client_id,year,month,field_type" });
    if (error) throw new Error(`cells: ${error.message}`);
  }
}

// ---- audit log ----
const auditRows = srcAudit
  .filter((a) => !SKIP.has(a.client_name))
  .map((a) => ({
    legacy_id: a.id,
    ts: a.ts,
    staff_id: staffByName(a.staff_user),
    staff_name: a.staff_user,
    action: a.action ?? "",
    client_id: idByDashName.get(a.client_name) ?? null,
    client_name: a.client_name,
    month: a.month,
    field_type: a.field_type,
    detail: a.detail,
  }));
console.log(`Audit log: ${auditRows.length} of ${srcAudit.length}`);
if (COMMIT) {
  for (let i = 0; i < auditRows.length; i += 500) {
    const { error } = await hub.from("remit_audit_log").upsert(auditRows.slice(i, i + 500), { onConflict: "legacy_id" });
    if (error) throw new Error(`audit: ${error.message}`);
  }
}

console.log(COMMIT ? "\nDone." : "\nDry run only. Re-run with --commit to write.");
