// One-time (and re-runnable) copy of the old Cleanup Ops Supabase project
// into the Hub: clients, engagements, accounts, checklists + templates, and
// hours (which become timesheet entries). Original UUIDs are preserved, so
// running it again later (e.g. a final catch-up at cutover) just updates.
//
//   Dry run (reads only, prints what it WOULD do):
//     node --env-file=.env.local scripts/import-cleanup-ops.mjs
//   Real run:
//     node --env-file=.env.local scripts/import-cleanup-ops.mjs --commit
//
// Needs in .env.local (never commit, never paste in chat):
//   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   -> the Hub
//   CLEANUP_OPS_URL, CLEANUP_OPS_SERVICE_KEY               -> the OLD project
//
// Run it BEFORE locking pay periods: locked dates reject imported hours.
//
// Cutover (the old app stops being the source of truth):
//   --final           do one last tracker + hours copy, then RETIRE it. After
//                     that this script never touches engagements, checklists
//                     or hours again (so it can't overwrite work done in the
//                     Hub). Writes scripts/.cleanup-cutover.json.
//   --finance-final   same, for fees/commission, once finance is run in the Hub.
//   --force-tracker / --force-finance   override a retired copy (rarely wise).

import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MARKER = join(dirname(fileURLToPath(import.meta.url)), ".cleanup-cutover.json");
const cutover = existsSync(MARKER) ? JSON.parse(readFileSync(MARKER, "utf8")) : { tracker: false, finance: false };
const FINAL = process.argv.includes("--final");
const FINANCE_FINAL = process.argv.includes("--finance-final");
const COMMIT = process.argv.includes("--commit") || FINAL || FINANCE_FINAL;
const copyTracker = process.argv.includes("--force-tracker") || !cutover.tracker;
const copyFinance = process.argv.includes("--force-finance") || !cutover.finance;
const onlyIfCopying = (rows) => (copyTracker ? rows : []);

const need = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "CLEANUP_OPS_URL", "CLEANUP_OPS_SERVICE_KEY"];
const missing = need.filter((k) => !process.env[k] || process.env[k] === "not-set-yet");
if (missing.length) {
  console.error(`Missing in .env.local: ${missing.join(", ")}`);
  process.exit(1);
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const hub = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const old = createClient(process.env.CLEANUP_OPS_URL, process.env.CLEANUP_OPS_SERVICE_KEY, opts);

async function fetchAll(db, table, columns = "*") {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).range(from, from + 999);
    if (error) throw new Error(`Reading ${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

async function upsertAll(table, rows, onConflict = "id") {
  if (!COMMIT || rows.length === 0) return;
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await hub.from(table).upsert(rows.slice(i, i + 500), { onConflict });
    if (error) throw new Error(`Writing ${table}: ${error.message}`);
  }
}

function stableUuid(seed) {
  const h = createHash("sha1").update(seed).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const norm = (s) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const issues = [];

console.log(COMMIT ? "== REAL RUN (writing to the Hub) ==" : "== DRY RUN (nothing will be written) ==");
if (!copyTracker) console.log("Tracker + hours copy is RETIRED (cutover done): engagements, checklists and hours are not touched.");
if (!copyFinance) console.log("Finance copy is RETIRED: fees and commission are not touched.");

// ---- Load everything ----
const oldStaff = await fetchAll(old, "staff");
const oldClients = onlyIfCopying(await fetchAll(old, "clients"));
let oldEngagements = onlyIfCopying(await fetchAll(old, "engagements"));
let oldAccounts = onlyIfCopying(await fetchAll(old, "engagement_accounts"));
const oldTemplates = onlyIfCopying(await fetchAll(old, "checklist_templates"));
const oldTemplateItems = onlyIfCopying(await fetchAll(old, "checklist_template_items"));
const oldSpecs = onlyIfCopying(await fetchAll(old, "account_task_specs"));
let oldItems = onlyIfCopying(await fetchAll(old, "checklist_items"));
let oldHours = onlyIfCopying(await fetchAll(old, "hours_entries"));

// Clients whose Cleanup Ops data is now maintained in the Hub itself (finished
// in the Hub, hours combined by hand). Their engagements, accounts, checklist
// steps and hours are NEVER copied again, so a catch-up run can't overwrite
// the Hub edits. Names are matched against the OLD app's client names.
const FROZEN_CLIENT_NAMES = ["rc labelle enterprises"];
{
  const frozenClientIds = new Set(
    oldClients.filter((c) => FROZEN_CLIENT_NAMES.includes(norm(c.name))).map((c) => c.id),
  );
  const frozenEngagementIds = new Set(
    oldEngagements.filter((e) => frozenClientIds.has(e.client_id)).map((e) => e.id),
  );
  if (frozenEngagementIds.size > 0) {
    oldEngagements = oldEngagements.filter((e) => !frozenEngagementIds.has(e.id));
    oldAccounts = oldAccounts.filter((a) => !frozenEngagementIds.has(a.engagement_id));
    oldItems = oldItems.filter((i) => !frozenEngagementIds.has(i.engagement_id));
    oldHours = oldHours.filter((h) => !frozenEngagementIds.has(h.engagement_id));
    issues.push(
      `Frozen (edited in the Hub, not copied): ${frozenEngagementIds.size} engagement(s) for ${[...FROZEN_CLIENT_NAMES].join(", ")}.`,
    );
  }
}

const hubStaff = await fetchAll(hub, "staff", "id, email, role, full_name");
const hubClients = await fetchAll(hub, "clients", "id, display_name, legal_name");

// ---- Staff: match by email ----
const staffMap = new Map(); // old staff id (and old auth user id) -> hub staff id
const hubStaffByEmail = new Map(hubStaff.map((s) => [norm(s.email), s]));
for (const s of oldStaff) {
  const match = hubStaffByEmail.get(norm(s.email));
  if (match) {
    staffMap.set(s.id, match.id);
    if (s.user_id) staffMap.set(s.user_id, match.id);
  } else {
    issues.push(`Staff not in the Hub (add them in Settings -> Staff first): ${s.full_name} <${s.email}>`);
  }
}

// ---- Clients: match by name, create what's missing ----
const clientMap = new Map(); // old client id -> hub client id
const hubClientByName = new Map();
for (const c of hubClients) {
  hubClientByName.set(norm(c.display_name), c.id);
  hubClientByName.set(norm(c.legal_name), c.id);
}
const clientsToCreate = [];
for (const c of oldClients) {
  const hubId = hubClientByName.get(norm(c.name));
  if (hubId) {
    clientMap.set(c.id, hubId);
  } else {
    clientsToCreate.push(c);
  }
}
for (const c of clientsToCreate) {
  if (COMMIT) {
    const { data, error } = await hub
      .from("clients")
      .insert({
        legal_name: c.name,
        display_name: c.name,
        status: c.active ? "active" : "inactive",
        contact_name: c.contact_name,
        email: c.contact_email,
        notes: c.notes,
        ignition_client_slug: c.ignition_client_slug,
      })
      .select("id")
      .single();
    if (error) throw new Error(`Creating client ${c.name}: ${error.message}`);
    clientMap.set(c.id, data.id);
  } else {
    clientMap.set(c.id, `(new) ${c.id}`);
  }
}
if (COMMIT) {
  for (const c of oldClients) {
    if (c.ignition_client_slug) {
      await hub.from("clients").update({ ignition_client_slug: c.ignition_client_slug }).eq("id", clientMap.get(c.id));
    }
  }
}

// ---- Tracker tables ----
await upsertAll(
  "cleanup_checklist_templates",
  oldTemplates.map((t) => ({ id: t.id, name: t.name, is_default: t.is_default, active: t.active, created_at: t.created_at })),
);
await upsertAll(
  "cleanup_checklist_template_items",
  oldTemplateItems.map((t) => ({
    id: t.id,
    template_id: t.template_id,
    phase: t.phase,
    title: t.title,
    sort_order: t.sort_order,
    admin_only: t.admin_only,
  })),
);
if (COMMIT && copyTracker) {
  const { error } = await hub.from("cleanup_account_task_specs").delete().not("id", "is", null);
  if (error) throw new Error(`Clearing task specs: ${error.message}`);
}
await upsertAll(
  "cleanup_account_task_specs",
  oldSpecs.map((s) => ({ kind: s.kind, phase: s.phase, title: s.title, sort_order: s.sort_order })),
);

const engagementRows = oldEngagements.map((e) => ({
  id: e.id,
  client_id: clientMap.get(e.client_id),
  period_label: e.period_label,
  scope_label: e.scope_label,
  period_start: e.period_start,
  period_end: e.period_end,
  sort_order: e.sort_order,
  assigned_staff_id: e.assigned_staff_id ? staffMap.get(e.assigned_staff_id) ?? null : null,
  status: e.status,
  work_started_on: e.work_started_on,
  work_completed_on: e.work_completed_on,
  notes: e.notes,
  ignition_proposal_slug: e.ignition_proposal_slug,
  ignition_proposal_ref: e.ignition_proposal_ref,
}));
for (const e of oldEngagements) {
  if (e.assigned_staff_id && !staffMap.has(e.assigned_staff_id)) {
    issues.push(`Engagement ${e.period_label} has an assignee who isn't in the Hub; it will import unassigned.`);
  }
}
await upsertAll("cleanup_engagements", engagementRows);

await upsertAll(
  "cleanup_engagement_accounts",
  oldAccounts.map((a) => ({
    id: a.id,
    engagement_id: a.engagement_id,
    kind: a.kind,
    name: a.name,
    sort_order: a.sort_order,
    created_at: a.created_at,
    updated_at: a.updated_at,
  })),
);

await upsertAll(
  "cleanup_checklist_items",
  oldItems.map((i) => ({
    id: i.id,
    engagement_id: i.engagement_id,
    account_id: i.account_id,
    phase: i.phase,
    title: i.title,
    sort_order: i.sort_order,
    admin_only: i.admin_only,
    is_done: i.is_done,
    is_blocked: i.is_blocked,
    done_at: i.done_at,
    done_by: i.done_by ? staffMap.get(i.done_by) ?? null : null,
    note: i.note,
    created_at: i.created_at,
    updated_at: i.updated_at,
  })),
);

// ---- Hours -> timesheet entries (one per staff/engagement/day) ----
let categoryId = null;
{
  const { data } = await hub.from("timesheet_categories").select("id").eq("name", "Cleanup").maybeSingle();
  categoryId = data?.id ?? null;
  if (!categoryId) issues.push("The 'Cleanup' timesheet category is missing (run migration 0011 first).");
}
const engagementClient = new Map(oldEngagements.map((e) => [e.id, clientMap.get(e.client_id)]));
const grouped = new Map();
let skippedHours = 0;
for (const h of oldHours) {
  const staffId = staffMap.get(h.staff_id);
  if (!staffId) {
    skippedHours += Number(h.hours);
    continue;
  }
  const key = `${staffId}|${h.engagement_id}|${h.worked_on}`;
  const g = grouped.get(key) ?? { staffId, engagementId: h.engagement_id, date: h.worked_on, hours: 0, notes: [] };
  g.hours += Number(h.hours);
  if (h.note?.trim() && !g.notes.includes(h.note.trim())) g.notes.push(h.note.trim());
  grouped.set(key, g);
}
const timeRows = [...grouped.values()].map((g) => ({
  id: stableUuid(`cleanup-hours|${g.staffId}|${g.engagementId}|${g.date}`),
  staff_id: g.staffId,
  client_id: engagementClient.get(g.engagementId),
  category_id: categoryId,
  engagement_id: g.engagementId,
  entry_date: g.date,
  hours: g.hours,
  note: g.notes.join(" / ") || null,
}));
if (skippedHours > 0) issues.push(`${skippedHours} hours belong to staff who aren't in the Hub and were NOT imported.`);
// Only write hours that are new or actually different. Rewriting an unchanged
// row still counts as an edit, and locked pay periods (rightly) reject that.
let changedTimeRows = timeRows;
if (copyTracker && timeRows.length > 0) {
  const existing = new Map((await fetchAll(hub, "time_entries", "id, hours, note")).map((r) => [r.id, r]));
  changedTimeRows = timeRows.filter((r) => {
    const e = existing.get(r.id);
    return !e || Number(e.hours) !== Number(r.hours) || (e.note ?? null) !== (r.note ?? null);
  });
}
try {
  await upsertAll("time_entries", changedTimeRows);
} catch (err) {
  issues.push(`Hours import failed (is a pay period locked?): ${err.message}`);
}

// ---- Keep everyone's Cleanup Ops access ----
const grants = [];
for (const s of copyTracker ? oldStaff : []) {
  const hubId = staffMap.get(s.id);
  const hubRole = hubStaff.find((h) => h.id === hubId)?.role;
  if (hubId && s.active && hubRole !== "admin") {
    grants.push({ staff_id: hubId, module_key: "cleanup_ops" });
  }
}
await upsertAll("module_access", grants, "staff_id,module_key");

// ---- Finance (admin-only data): billing, extra fees, commission, cost rates ----
const sum = (rows, f) => rows.reduce((t, r) => t + Number(f(r)), 0);
const countHub = async (table, filter) => {
  if (!COMMIT) return "(dry run)";
  let q = hub.from(table).select("*", { count: "exact", head: true });
  if (filter) q = filter(q);
  const { count } = await q;
  return count;
};
const financeReport = [];
if (copyFinance) {
  try {
    const oldBilling = await fetchAll(old, "engagement_billing");
    const oldFees = await fetchAll(old, "engagement_extra_fees");
    const oldRates = await fetchAll(old, "staff_cost_rates");
    const oldPayouts = await fetchAll(old, "commission_payouts");
    const oldSettings = await fetchAll(old, "app_settings");

    const hubEngagementIds = new Set((await fetchAll(hub, "cleanup_engagements", "id")).map((e) => e.id));
    const inHub = (r) => hubEngagementIds.has(r.engagement_id);
    const billing = oldBilling.filter(inHub);
    const fees = oldFees.filter(inHub);
    const skipped = oldBilling.length - billing.length + (oldFees.length - fees.length);
    if (skipped > 0) issues.push(`${skipped} fee row(s) belong to engagements that don't exist in the Hub yet and were skipped.`);

    const mapStaff = (id) => (id ? staffMap.get(id) ?? null : null);

    await upsertAll(
      "cleanup_engagement_billing",
      billing.map((b) => ({
        engagement_id: b.engagement_id,
        total_fee: b.total_fee,
        tax_carveout: b.tax_carveout,
        billing_type: b.billing_type,
        deposit_paid_on: b.deposit_paid_on,
        deposit_collected_override: b.deposit_collected_override,
        balance_paid_on: b.balance_paid_on,
        balance_collected_override: b.balance_collected_override,
        commission_staff_id: mapStaff(b.commission_staff_id),
        commission_rate: b.commission_rate,
        carveout_confirmed: b.carveout_confirmed,
        carveout_note: b.carveout_note,
        excluded_setup_fees: b.excluded_setup_fees,
      })),
      "engagement_id",
    );
    await upsertAll(
      "cleanup_extra_fees",
      fees.map((f) => ({
        id: f.id,
        engagement_id: f.engagement_id,
        description: f.description,
        amount: f.amount,
        tax_carveout: f.tax_carveout,
        agreed_on: f.agreed_on,
        invoiced_on: f.invoiced_on,
        paid_on: f.paid_on,
        commissionable: f.commissionable,
        commission_rate: f.commission_rate,
        note: f.note,
        created_at: f.created_at,
      })),
    );
    await upsertAll(
      "cleanup_staff_cost_rates",
      oldRates
        .filter((r) => mapStaff(r.staff_id))
        .map((r) => ({
          id: r.id,
          staff_id: mapStaff(r.staff_id),
          hourly_cost: r.hourly_cost,
          effective_from: r.effective_from,
          note: r.note,
          created_at: r.created_at,
        })),
    );
    await upsertAll(
      "cleanup_commission_payouts",
      oldPayouts
        .filter((p) => mapStaff(p.staff_id))
        .map((p) => ({
          id: p.id,
          staff_id: mapStaff(p.staff_id),
          paid_on: p.paid_on,
          quarter_covered: p.quarter_covered,
          amount: p.amount,
          method_note: p.method_note,
          created_at: p.created_at,
        })),
    );
    await upsertAll(
      "cleanup_settings",
      oldSettings.map((s) => ({ key: s.key, value: s.value, description: s.description })),
      "key",
    );
    await upsertAll(
      "cleanup_staff_finance",
      oldStaff
        .filter((s) => mapStaff(s.id))
        .map((s) => ({ staff_id: mapStaff(s.id), earns_commission: s.earns_commission, commission_rate: s.commission_rate })),
      "staff_id",
    );

    // Ignition intake history, so proposals already handled in the old app don't reappear as pending.
    // ignoreDuplicates: rows already in the Hub (including new ones its own endpoint queued) are never touched.
    const oldIntake = await fetchAll(old, "intake_queue");
    if (COMMIT && oldIntake.length > 0) {
      const { error: intakeError } = await hub.from("cleanup_intake_queue").upsert(
        oldIntake.map((q) => ({
          id: q.id,
          ignition_proposal_slug: q.ignition_proposal_slug,
          ignition_proposal_ref: q.ignition_proposal_ref,
          proposal_name: q.proposal_name,
          client_name: q.client_name,
          ignition_client_slug: q.ignition_client_slug,
          accepted_at: q.accepted_at,
          total_value: q.total_value,
          currency: q.currency,
          match_reason: q.match_reason,
          raw: q.raw,
          status: q.status,
          matched_client_id: q.matched_client_id ? clientMap.get(q.matched_client_id) ?? null : null,
          reviewed_at: q.reviewed_at,
          review_note: q.review_note,
          created_at: q.created_at,
        })),
        { onConflict: "ignition_proposal_slug", ignoreDuplicates: true },
      );
      if (intakeError) throw new Error(`Writing cleanup_intake_queue: ${intakeError.message}`);
    }
    financeReport.push(["intake proposals", oldIntake.length, await countHub("cleanup_intake_queue")]);

    financeReport.push(["billing rows", oldBilling.length, await countHub("cleanup_engagement_billing")]);
    financeReport.push(["  total fees", sum(oldBilling, (b) => b.total_fee).toFixed(2), COMMIT ? sum(await fetchAll(hub, "cleanup_engagement_billing", "total_fee"), (b) => b.total_fee).toFixed(2) : "(dry run)"]);
    financeReport.push(["extra fees", oldFees.length, await countHub("cleanup_extra_fees")]);
    financeReport.push(["commission payouts", oldPayouts.length, await countHub("cleanup_commission_payouts")]);
    financeReport.push(["staff cost rates", oldRates.length, await countHub("cleanup_staff_cost_rates")]);
  } catch (err) {
    issues.push(`Finance copy skipped: ${err.message}. (If it mentions a missing table, run migration 0018 in the Hub first.)`);
  }
}

// ---- Reconciliation ----
const report = [["", "old app", "Hub"]];
report.push(["clients matched/created", oldClients.length, COMMIT ? clientMap.size : `${clientMap.size - clientsToCreate.length} matched, ${clientsToCreate.length} would be created`]);
report.push(["engagements", oldEngagements.length, await countHub("cleanup_engagements")]);
report.push(["accounts", oldAccounts.length, await countHub("cleanup_engagement_accounts")]);
report.push(["checklist steps", oldItems.length, await countHub("cleanup_checklist_items")]);
report.push(["  of which done", oldItems.filter((i) => i.is_done).length, await countHub("cleanup_checklist_items", (q) => q.eq("is_done", true))]);
report.push(["template items", oldTemplateItems.length, await countHub("cleanup_checklist_template_items")]);
report.push(["hours entries (rows)", oldHours.length, `${timeRows.length} day-rows after merging same-day entries (${changedTimeRows.length} new or changed)`]);
let hubHours = "(dry run)";
if (COMMIT) {
  const rows = await fetchAll(hub, "time_entries", "hours, engagement_id");
  hubHours = sum(rows.filter((r) => r.engagement_id), (r) => r.hours).toFixed(2);
}
report.push(["total cleanup hours", sum(oldHours, (h) => h.hours).toFixed(2), hubHours]);

console.log("\nReconciliation");
if (copyTracker) for (const [label, a, b] of report) console.log(`${label.padEnd(26)} ${String(a).padEnd(10)} ${b}`);
for (const [label, a, b] of financeReport) console.log(`${label.padEnd(26)} ${String(a).padEnd(10)} ${b}`);

if (clientsToCreate.length) {
  console.log(`\nClients ${COMMIT ? "created" : "that would be created"} in the Hub (no name match): ${clientsToCreate.map((c) => c.name).join(", ")}`);
}
if (issues.length) {
  console.log("\nNeeds attention:");
  for (const i of issues) console.log(` - ${i}`);
} else {
  console.log("\nNo issues found.");
}

// ---- Retire the copy once a final run succeeded ----
if (COMMIT && (FINAL || FINANCE_FINAL)) {
  const hoursFailed = issues.some((i) => i.startsWith("Hours import failed") || i.startsWith("Finance copy skipped"));
  if (hoursFailed) {
    console.log("\nNOT retiring the copy because of the problems above. Fix them and run again.");
  } else {
    const next = { ...cutover, ...(FINAL ? { tracker: true } : {}), ...(FINANCE_FINAL ? { finance: true } : {}) };
    writeFileSync(MARKER, JSON.stringify(next, null, 2));
    console.log(`\nRetired: ${FINAL ? "tracker + hours " : ""}${FINANCE_FINAL ? "finance " : ""}copy. This script will no longer overwrite those in the Hub.`);
  }
}
