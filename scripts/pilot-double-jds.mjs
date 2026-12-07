// Pilot: rebuild JDS HVAC's standing tasks from Double (the recurring tasks, their checklists and
// schedules), keeping the SOP-only tasks and folding SOP detail into the matching Double tasks.
// Needs migration 0042 (checklist column + the three new categories).
//   node --env-file=.env.local scripts/pilot-double-jds.mjs            (dry run)
//   node --env-file=.env.local scripts/pilot-double-jds.mjs --commit
import { createClient } from "@supabase/supabase-js";
const COMMIT = process.argv.includes("--commit");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: client } = await db.from("clients").select("id, display_name, preparer_staff_id, reviewer_staff_id").eq("display_name", "JDS HVAC").single();

// Close months are the statement month: a task due in the month AFTER the close month. Double's
// "quarterly, first month of the quarter, day 1" (Jan/Apr/Jul/Oct 1) is therefore the Dec/Mar/Jun/Sep close.
const QUARTER_CLOSES = [3, 6, 9, 12];

const NEW = [
  // ---- Weekly Bookkeeping (Double section "Weekly Bookkeeping")
  {
    phase: "Weekly Bookkeeping", title: "Payroll", frequency: "weekly", anchor_date: "2026-12-01", role: "preparer", sort_order: 910,
    how_to: "Friday pay: enter Tuesday, no later than noon Wednesday. Jeff is salaried; Greg is automatic 40 hours unless Jeff says otherwise. Both on Direct Deposit.",
    checklist: ["Enter Hours/New Hires", "Finalize Payroll", "Prepare ETD if this is the last payroll of the month"],
  },
  {
    phase: "Weekly Bookkeeping", title: "Publish Sales from Dext", frequency: "weekly", anchor_date: "2026-12-01", role: "preparer", sort_order: 930,
    how_to: "Jeff and Greg upload sales invoices to Dext. Verify the date, enter the customer name (first name plus street address if only a first name), Product/Service = Service, confirm the total, tax HST ON. If paid by e-transfer or cheque pick TD Bank 1626, otherwise leave blank.",
    checklist: null,
  },
  {
    phase: "Weekly Bookkeeping", title: "Weekly Tasks", frequency: "monthly", due_basis: "fixed_day", due_day: 9, role: "preparer", sort_order: 950, how_to: null,
    checklist: [
      "Refresh Weekly Bank Feeds if Required - Reach out to client for 2FA",
      "Publish Dext Receipts and Sales",
      "Reconcile All accounts up to date",
      "Categorize unknown transactions to Uncategorized Revenue/Expense and send query to client through Keeper",
      "Create Client Invoices",
      "Enter Outstanding A/P",
      "Email Outstanding Items - Keeper or Dextension",
      "Email Balance Sheet, PNL and Cash Flow Report if Month End is complete",
      "Enter Bill for cash receipts & pay from Shareholder account",
    ],
  },
  // ---- Tax Prep & Payment
  {
    phase: "Tax Prep & Payment", title: "Monthly ETD", frequency: "monthly", due_basis: "fixed_day", due_day: 31, role: "preparer", sort_order: 920,
    how_to: "Monthly PD7A: review it and email it to Jeff. S+D logs into the bank and sets the payment up for the 15th. Record the ETD on the Dashboard.",
    checklist: ["Print required Reports", "Calculate & Submit for approval", "Receive Approval", "Email client amount Due", "Enter payroll info in WSIB worksheet"],
  },
  { phase: "Tax Prep & Payment", title: "Pay ETD Online", frequency: "monthly", due_basis: "fixed_day", due_day: 10, role: "preparer", sort_order: 940, how_to: "Record the payment on the Dashboard.", checklist: null },
  {
    phase: "Tax Prep & Payment", title: "HST Return", frequency: "quarterly", only_months: QUARTER_CLOSES, due_basis: "fixed_day", due_day: 1, role: "preparer", sort_order: 960,
    how_to: "Quarterly (Jan/Apr/Jul/Oct). Email Jeff, pay at month-end, record on the Dashboard.",
    checklist: [
      "Print Reports and calculate amount and create journal entry - Info in Notes Section",
      "Submit filing for review",
      "Receive approval",
      "File HST online - Save Copy in Client Folder on Server",
      "Email client the amount due or refund amount",
      "Make payment online the day before it is due",
    ],
  },
  {
    phase: "Tax Prep & Payment", title: "WSIB", frequency: "quarterly", only_months: QUARTER_CLOSES, due_basis: "fixed_day", due_day: 1, role: "preparer", sort_order: 980, how_to: null,
    checklist: ["Create reports & fill out spreadsheet", "Get report signed off by colleague", "Enter amount in WSIB Portal", "Notify client of amount owing", "Remit payment if required"],
  },
  // ---- General
  {
    phase: "General", title: "Year End", frequency: "annually", only_months: [3], due_basis: "fixed_day", due_day: 15, role: "reviewer", sort_order: 930, how_to: "Year end is March 31.",
    checklist: [
      "Bank Reconciliations Completed.",
      "Detailed Review of Balance Sheet",
      "Detailed Review of PNL - including previous year comparison",
      "Copy of last Bank and Credit Card Statements",
      "Copies of Fixed Asset Purchases",
      "Copies for Leases, Loans",
      "Review of File and Memo Created",
      "All required reports printed",
      "Notice to Reader printed",
      "Binder sent to Accountant - if required",
    ],
  },
  // ---- Transaction Review: Double's report-based checks that the master checklist doesn't have yet
  { phase: "Transaction Review", title: "Transactions Without Payees", frequency: "monthly", role: "preparer", sort_order: 300, how_to: null, checklist: null },
  { phase: "Transaction Review", title: "Expense Inconsistency", frequency: "monthly", role: "preparer", sort_order: 310, how_to: null, checklist: null },
  { phase: "Transaction Review", title: "Tax Inconsistency", frequency: "monthly", role: "preparer", sort_order: 320, how_to: null, checklist: null },
  { phase: "Transaction Review", title: "Transactions Coded to Parent Accounts", frequency: "monthly", role: "preparer", sort_order: 330, how_to: null, checklist: null },
];

// SOP-era standing tasks that Double now covers: switched off (kept in the table, inactive).
const REPLACED = [
  "Run weekly payroll (enter Tuesday, by noon Wednesday)",
  "Publish sales invoices from Dext to QBO",
  "Prepare PD7A, email Jeff, set up ETD payment for the 15th, record on Dashboard",
  "Calculate and remit WSIB",
  "Prepare and file quarterly HST; pay; record on Dashboard",
];
// SOP-only tasks that stay, in the Double-style category they belong in.
const MOVE = { "Add feed deposits with no uploaded invoice (client name, Services with HST)": "Transaction Review", "Ensure corporate tax paid by June 30; quarterly instalments": "Tax Prep & Payment" };

const { data: existing } = await db.from("client_close_extra_tasks").select("id, title, phase, active").eq("client_id", client.id).eq("active", true);
console.log("current standing tasks:", existing.length);
for (const t of REPLACED) console.log("  switch off:", existing.some((e) => e.title === t) ? "" : "(not found) ", t);
for (const [t, p] of Object.entries(MOVE)) console.log("  move to", p + ":", t);
for (const n of NEW) console.log("  add:", n.phase, "|", n.title, "|", n.frequency, n.due_day ? "day " + n.due_day : "", (n.checklist ?? []).length ? `(${n.checklist.length} steps)` : "");

if (COMMIT) {
  const off = await db.from("client_close_extra_tasks").update({ active: false }).eq("client_id", client.id).in("title", REPLACED);
  if (off.error) throw off.error;
  for (const [t, p] of Object.entries(MOVE)) {
    const r = await db.from("client_close_extra_tasks").update({ phase: p }).eq("client_id", client.id).eq("title", t);
    if (r.error) throw r.error;
  }
  const again = existing.filter((e) => NEW.some((n) => n.title === e.title && n.phase === e.phase));
  if (again.length > 0) throw new Error("Already loaded once (" + again.map((a) => a.title).join(", ") + "). Delete those standing tasks first to re-run.");
  const rows = NEW.map((n) => ({
    client_id: client.id,
    phase: n.phase,
    title: n.title,
    sort_order: n.sort_order,
    frequency: n.frequency,
    anchor_date: n.anchor_date ?? null,
    only_months: n.only_months ?? null,
    role: n.role,
    due_basis: n.due_basis ?? null,
    due_day: n.due_day ?? null,
    due_offset_days: 0,
    how_to: n.how_to,
    checklist: n.checklist,
    active: true,
  }));
  const ins = await db.from("client_close_extra_tasks").insert(rows);
  if (ins.error) throw ins.error;
  console.log("done: added", rows.length);
}
