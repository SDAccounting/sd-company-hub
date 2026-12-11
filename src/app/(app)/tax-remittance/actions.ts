"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { MONTHS, REMIT_BY_KEY } from "@/lib/remit";
import { rowToCell, CELL_COLUMNS, type CellRow } from "@/lib/remit-db";
import { sendWorkflowEmail } from "@/lib/remit-notify";
import { isApprovedCell, stageLabels, stagesFor, workDone, type TypeSetup } from "@/lib/remit-logic";

export type CellAction =
  | { kind: "prereview" }
  | { kind: "clearPrereview" }
  | { kind: "stage"; stage: "filed" | "paid" | "notified"; date: string }
  | { kind: "clearStage"; stage: "filed" | "paid" | "notified" }
  | { kind: "nil"; on: boolean; conf: string }
  | { kind: "amount"; amount: number | null }
  | { kind: "proof"; path: string }
  | { kind: "approve" }
  | { kind: "clearApproval" }
  | { kind: "forceComplete" }
  | { kind: "hold"; on: boolean };

const STAGE_COLS = {
  filed: ["filed_date", "filed_staff_id"],
  paid: ["paid_date", "paid_staff_id"],
  notified: ["notified_date", "notified_staff_id"],
} as const;

export async function updateRemitCell(
  clientId: string,
  month: string,
  field: string,
  action: CellAction,
  overrideRequested = false,
): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const me = access.staff;
  // The old "Master Override": only an admin who has switched it on can skip the usual restrictions.
  const override = me.role === "admin" && overrideRequested;

  const type = REMIT_BY_KEY.get(field);
  if (!type || !(MONTHS as readonly string[]).includes(month)) return { error: "Unknown remittance." };
  const year = new Date().getFullYear();

  const supabase = await createClient();
  const [{ data: client }, { data: tax }, { data: existing }] = await Promise.all([
    supabase.from("clients").select("display_name, remit_owner_staff_id").eq("id", clientId).maybeSingle<{ display_name: string; remit_owner_staff_id: string | null }>(),
    supabase.from("client_tax_accounts").select("we_pay, we_file, filing_months").eq("client_id", clientId).eq("tax_type", type.tax).limit(1).maybeSingle<{ we_pay: boolean; we_file: boolean; filing_months: string[] | null }>(),
    supabase.from("remit_cells").select(CELL_COLUMNS).eq("client_id", clientId).eq("year", year).eq("month", month).eq("field_type", field).maybeSingle<CellRow>(),
  ]);
  if (!client) return { error: "Client not found." };

  const setup: TypeSetup = { months: tax?.filing_months ?? [], wePay: tax?.we_pay ?? false, weFile: tax?.we_file ?? true };
  const cell = rowToCell(existing);
  const ownerId = client.remit_owner_staff_id;
  const isOwner = ownerId === me.id;
  const reviewedItMyself = cell.prereviewBy === me.id;
  const canWork = override || (isOwner && !reviewedItMyself);

  const patch: Record<string, unknown> = {};
  let auditAction = "";
  let detail = "";
  const today = new Date().toISOString().slice(0, 10);

  switch (action.kind) {
    case "prereview":
      if (cell.prereviewBy) return { error: "Already reviewed." };
      patch.prereview_staff_id = me.id;
      auditAction = "Reviewed";
      break;

    case "clearPrereview":
      if (!override && cell.prereviewBy !== me.id) return { error: "Only the person who reviewed it can clear that." };
      patch.prereview_staff_id = null;
      patch.review_email_sent = false;
      auditAction = "Review cleared";
      break;

    case "stage": {
      if (!canWork) {
        return { error: reviewedItMyself ? "You reviewed this, so another team member must do the work." : `Only ${client.display_name}'s owner can mark this.` };
      }
      if (!override && !cell.prereviewBy) return { error: "Complete the review first." };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(action.date)) return { error: "Pick a date." };
      const regularFiled = action.stage === "filed" && field !== "ye" && !cell.nil && setup.weFile;
      if (regularFiled && !cell.proof && !override) return { error: "Upload proof of filing before marking this Filed." };
      const [dateCol, staffCol] = STAGE_COLS[action.stage];
      patch[dateCol] = action.date;
      patch[staffCol] = me.id;
      auditAction = stageLabels(field)[action.stage];
      detail = action.date;
      break;
    }

    case "clearStage": {
      if (!canWork) return { error: "You can't change this one." };
      const [dateCol, staffCol] = STAGE_COLS[action.stage];
      patch[dateCol] = null;
      patch[staffCol] = null;
      patch.reviewed_staff_id = null; // work is no longer complete, so approval no longer stands
      patch.reviewed_date = null;
      patch.approval_email_sent = false;
      auditAction = "Stage cleared";
      detail = stageLabels(field)[action.stage];
      break;
    }

    case "nil":
      if (field !== "etd") return { error: "Only ETD can be a NIL return." };
      if (!canWork) return { error: "You can't change this one." };
      patch.nil_confirmed = action.on;
      patch.nil_conf_num = action.on ? action.conf.trim() || null : null;
      patch.nil_date = action.on ? today : null;
      patch.nil_staff_id = action.on ? me.id : null;
      auditAction = action.on ? "NIL on" : "NIL off";
      detail = action.on ? action.conf.trim() : "";
      break;

    case "amount":
      if (!canWork) return { error: "You can't change this one." };
      if (action.amount !== null && (!Number.isFinite(action.amount) || action.amount < 0)) return { error: "Enter a valid amount." };
      patch.amount = action.amount;
      auditAction = "Amount set";
      detail = action.amount === null ? "" : action.amount.toFixed(2);
      break;

    case "proof":
      if (!canWork) return { error: "You can't change this one." };
      patch.filed_proof = action.path;
      auditAction = "Proof uploaded";
      detail = action.path.split("/").pop() ?? "";
      break;

    case "approve": {
      if (!override) {
        if (!cell.prereviewBy) return { error: "Complete the review first." };
        if (!workDone(type, setup, cell)) return { error: "Finish all the steps above before final approval." };
        const filer = cell.filed?.by ?? cell.notified?.by ?? ownerId;
        if (filer === me.id) return { error: "Someone other than the person who did the work has to give final approval." };
      }
      patch.reviewed_staff_id = me.id;
      patch.reviewed_date = today;
      auditAction = "Approved";
      break;
    }

    case "hold":
      // Anyone on the team can mark or unmark this, at any stage.
      patch.client_hold = action.on;
      auditAction = action.on ? "Client did not pay or approve" : "Client hold removed";
      break;

    case "forceComplete": {
      if (!override) return { error: "Switch Override on first." };
      const s = stagesFor(type, setup, cell);
      if (!cell.prereviewBy) patch.prereview_staff_id = me.id;
      if (s.needFiled && !cell.filed) { patch.filed_date = today; patch.filed_staff_id = me.id; }
      if (s.needPaid && !cell.paid) { patch.paid_date = today; patch.paid_staff_id = me.id; }
      if (!cell.notified) { patch.notified_date = today; patch.notified_staff_id = me.id; }
      patch.reviewed_staff_id = me.id;
      patch.reviewed_date = today;
      auditAction = "Force completed (override)";
      break;
    }

    case "clearApproval": {
      const approver = cell.approvedBy;
      if (!override && approver !== me.id) return { error: "Only the approver can clear that." };
      if (!isApprovedCell(cell)) return { error: "Not approved." };
      patch.reviewed_staff_id = null;
      patch.reviewed_date = null;
      patch.auto_cleared = false;
      auditAction = "Approval cleared";
      break;
    }
  }

  const { error } = await supabase
    .from("remit_cells")
    .upsert(
      { client_id: clientId, year, month, field_type: field, ...patch, updated_at: new Date().toISOString() },
      { onConflict: "client_id,year,month,field_type" },
    );
  if (error) return { error: error.message };

  // Workflow emails (the old dashboard's "review done" and "ready for approval").
  if (action.kind === "prereview" || action.kind === "stage" || action.kind === "nil") {
    const after = rowToCell({ ...(existing ?? {}), ...patch } as CellRow);
    const flags: Record<string, boolean> = {};
    const base = { clientName: client.display_name, field, month, ownerId, actorId: me.id, wePay: setup.wePay, weFile: setup.weFile };
    if (action.kind === "prereview" && !cell.reviewEmailSent) {
      if (await sendWorkflowEmail({ ...base, event: "review_done" })) flags.review_email_sent = true;
    }
    if (!cell.approvalEmailSent && !after.approvedBy && workDone(type, setup, after)) {
      if (await sendWorkflowEmail({ ...base, event: "ready_for_approval" })) flags.approval_email_sent = true;
    }
    if (Object.keys(flags).length > 0) {
      await supabase.from("remit_cells").update(flags).eq("client_id", clientId).eq("year", year).eq("month", month).eq("field_type", field);
    }
  }

  await supabase.from("remit_audit_log").insert({
    staff_id: me.id,
    staff_name: me.full_name,
    action: override && action.kind !== "forceComplete" ? `${auditAction} (override)` : auditAction,
    client_id: clientId,
    client_name: client.display_name,
    month,
    field_type: field,
    detail,
  });

  revalidatePath("/tax-remittance");
  return {};
}

function checkCloseDate(date: string, closeMonth: string, closeYear: number): string | null {
  const end = new Date(Date.UTC(closeYear, MONTHS.indexOf(closeMonth as (typeof MONTHS)[number]) + 1, 0)).toISOString().slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
  if (date <= end) return `${closeMonth} ends on ${end}, so the close date has to be after that.`;
  if (date > parts) return "The close date can't be in the future.";
  return null;
}

/**
 * The month-end close checkbox. Anyone can close a month once; after that only an
 * admin can change the date or reopen it (as in the old dashboard).
 */
export async function updateMonthEnd(
  clientId: string,
  closeMonth: string,
  closeYear: number,
  action: { kind: "complete"; date: string } | { kind: "change"; date: string } | { kind: "clear" },
): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const me = access.staff;
  if (!(MONTHS as readonly string[]).includes(closeMonth)) return { error: "Unknown month." };
  const thisYear = new Date().getFullYear();
  if (closeYear !== thisYear && closeYear !== thisYear - 1) return { error: "That year isn't open." };

  const supabase = await createClient();
  const [{ data: client }, { data: existing }] = await Promise.all([
    supabase.from("clients").select("display_name").eq("id", clientId).maybeSingle<{ display_name: string }>(),
    supabase
      .from("remit_cells")
      .select("filed_date")
      .eq("client_id", clientId)
      .eq("year", closeYear)
      .eq("month", closeMonth)
      .eq("field_type", "monthend")
      .maybeSingle<{ filed_date: string | null }>(),
  ]);
  if (!client) return { error: "Client not found." };
  const closed = !!existing?.filed_date;
  if (action.kind === "complete") {
    const { data: flags } = await supabase.from("clients").select("in_close_tracker").eq("id", clientId).maybeSingle<{ in_close_tracker: boolean | null }>();
    if (flags?.in_close_tracker) return { error: "This client's month-end ticks automatically once the Close Tracker tasks are done." };
  }

  let patch: { filed_date: string | null; filed_staff_id: string | null };
  let label: string;
  let detail = "";
  if (action.kind === "complete") {
    if (closed) return { error: "That month is already closed." };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(action.date)) return { error: "Pick the close date." };
    const bad = checkCloseDate(action.date, closeMonth, closeYear);
    if (bad) return { error: bad };
    patch = { filed_date: action.date, filed_staff_id: me.id };
    label = "Month-end complete";
    detail = action.date;
  } else {
    if (me.role !== "admin") return { error: "Only an admin can change a closed month." };
    if (action.kind === "change") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(action.date)) return { error: "Pick the close date." };
      const bad = checkCloseDate(action.date, closeMonth, closeYear);
      if (bad) return { error: bad };
      patch = { filed_date: action.date, filed_staff_id: me.id };
      label = "Month-end close date changed";
      detail = action.date;
    } else {
      patch = { filed_date: null, filed_staff_id: null };
      label = "Month-end cleared";
    }
  }

  const { error } = await supabase
    .from("remit_cells")
    .upsert(
      { client_id: clientId, year: closeYear, month: closeMonth, field_type: "monthend", ...patch, updated_at: new Date().toISOString() },
      { onConflict: "client_id,year,month,field_type" },
    );
  if (error) return { error: error.message };

  await supabase.from("remit_audit_log").insert({
    staff_id: me.id,
    staff_name: me.full_name,
    action: label,
    client_id: clientId,
    client_name: client.display_name,
    month: closeMonth,
    field_type: "monthend",
    detail,
  });

  revalidatePath("/tax-remittance");
  return {};
}

/**
 * The "Financials sent" checkbox beside month-end: ticked once the month is closed and the
 * financials have gone to the client. Anyone can tick it; only an admin can clear it.
 */
export async function updateFinancialsSent(clientId: string, closeMonth: string, closeYear: number, sent: boolean): Promise<{ error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const me = access.staff;
  if (!(MONTHS as readonly string[]).includes(closeMonth)) return { error: "Unknown month." };
  const supabase = await createClient();
  const [{ data: client }, { data: monthEnd }, { data: existing }] = await Promise.all([
    supabase.from("clients").select("display_name").eq("id", clientId).maybeSingle<{ display_name: string }>(),
    supabase.from("remit_cells").select("filed_date").eq("client_id", clientId).eq("year", closeYear).eq("month", closeMonth).eq("field_type", "monthend").maybeSingle<{ filed_date: string | null }>(),
    supabase.from("remit_cells").select("filed_date").eq("client_id", clientId).eq("year", closeYear).eq("month", closeMonth).eq("field_type", "financials_sent").maybeSingle<{ filed_date: string | null }>(),
  ]);
  if (!client) return { error: "Client not found." };
  if (sent) {
    if (!monthEnd?.filed_date) return { error: "Close the month-end first." };
    if (existing?.filed_date) return { error: "Already marked as sent." };
  } else if (me.role !== "admin") {
    return { error: "Only an admin can clear this." };
  }
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
  const { error } = await supabase
    .from("remit_cells")
    .upsert(
      { client_id: clientId, year: closeYear, month: closeMonth, field_type: "financials_sent", filed_date: sent ? today : null, filed_staff_id: sent ? me.id : null, updated_at: new Date().toISOString() },
      { onConflict: "client_id,year,month,field_type" },
    );
  if (error) return { error: error.message };
  await supabase.from("remit_audit_log").insert({
    staff_id: me.id,
    staff_name: me.full_name,
    action: sent ? "Financials sent" : "Financials sent cleared",
    client_id: clientId,
    client_name: client.display_name,
    month: closeMonth,
    field_type: "financials_sent",
    detail: sent ? today : "",
  });
  revalidatePath("/tax-remittance");
  revalidatePath(`/close-tracker/${clientId}`);
  return {};
}

/** Admin only: emails the signed-in admin their own reminder, to check the format. */
export async function sendTestReminder(): Promise<{ message: string }> {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") return { message: "Only admins can send a test." };
  const { buildReminders, sendResend } = await import("@/lib/remit-reminders");
  const { emails } = await buildReminders(true);
  const mine = emails.find((e) => e.staffId === access.staff!.id);
  if (!mine) return { message: "You have nothing outstanding right now, so there's no reminder to send you." };
  const r = await sendResend({ to: mine.to, subject: `[TEST] ${mine.subject}`, html: mine.html });
  return { message: r.ok ? `Test reminder sent to ${mine.to} (${mine.items} items).` : `Couldn't send it: ${r.error}` };
}

/** A short-lived link to a stored proof document (the bucket is private). */
export async function proofUrl(path: string): Promise<{ url?: string; error?: string }> {
  const access = await getStaffAccess();
  if (!access.staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("filing-proofs").createSignedUrl(path, 300);
  if (error || !data) return { error: error?.message ?? "Couldn't open that file." };
  return { url: data.signedUrl };
}
