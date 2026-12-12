"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { closeMonthDate } from "@/lib/close-tracker";
import { loadCategories } from "@/lib/close-categories";
import { itemsForTask, makeDueFor, type NewItem, type TaskRow } from "@/lib/close-build";
import type { CloseStatus } from "@/lib/types";
import { MONTHS, monthEndApplies } from "@/lib/remit";
import { LOCKED_MESSAGE, closeIsLocked, readyForReview } from "@/lib/close-flow";

/**
 * Creates the close for the previous month (statements dated then, worked now):
 * the master checklist, one intake and one reconcile step per account, and the
 * client's own standing tasks, each with a role and due date.
 */
export async function startClose(clientId: string) {
  const supabase = await createClient();
  const monthDate = closeMonthDate();
  const cats = await loadCategories(supabase);

  const { data: client } = await supabase
    .from("clients")
    .select("close_checklist_template_id, categorize_day, close_day, preparer_staff_id, reviewer_staff_id, service_level")
    .eq("id", clientId)
    .maybeSingle();
  const clientCategorize = client?.categorize_day ?? 7;
  const clientClose = client?.close_day ?? 25;

  let templateId = client?.close_checklist_template_id ?? null;
  if (!templateId) {
    const { data: defaultTemplate } = await supabase
      .from("close_checklist_templates")
      .select("id")
      .eq("is_default", true)
      .maybeSingle();
    templateId = defaultTemplate?.id ?? null;
  }

  const { data: close, error } = await supabase
    .from("client_closes")
    .insert({
      client_id: clientId,
      month_date: monthDate,
      status: "in_progress",
      started_at: new Date().toISOString(),
      preparer_staff_id: client?.preparer_staff_id ?? null,
      reviewer_staff_id: client?.reviewer_staff_id ?? null,
    })
    .select("id")
    .single();

  if (error) throw new Error(`Couldn't start close: ${error.message}`);

  const newItems: NewItem[] = [];

  const dueFor = makeDueFor(cats, monthDate, clientCategorize, clientClose);

  const pushTask = (row: TaskRow, source: "extra" | "template") => {
    const made = itemsForTask(row, monthDate, dueFor, source);
    newItems.push(...made);
    return made.length;
  };

  // Year-end-only clients: a short checklist instead of the monthly one.
  if (client?.service_level === "year_end_only") {
    const closeDue = dueFor("Final Review", "close", 0);
    const early = dueFor("Monthly Bookkeeping", "categorize", 0);
    const items: NewItem[] = [
      { phase: "Monthly Bookkeeping", title: "Request year-end documents and statements from the client", sort_order: 10, role: "preparer", due_date: early, how_to: null, claude_skill: null },
      { phase: "Year-End", title: "Year-end prep", sort_order: 20, role: "preparer", due_date: closeDue, how_to: null, claude_skill: null },
      { phase: "Year-End", title: "Year-end review", sort_order: 30, role: "reviewer", due_date: closeDue, how_to: null, claude_skill: null },
    ];
    const { error: yeError } = await supabase.from("close_checklist_items").insert(items.map((item) => ({ close_id: close.id, ...item })));
    if (yeError) throw new Error(`Close started but its checklist couldn't be built: ${yeError.message}`);
    revalidatePath("/close-tracker");
    revalidatePath(`/close-tracker/${clientId}`);
    return;
  }

  // Client tasks first: some take over a master-checklist task or an account's intake/reconcile step.
  const { data: extras } = await supabase
    .from("client_close_extra_tasks")
    .select("id, phase, title, sort_order, frequency, only_months, anchor_date, once_month, role, due_basis, due_offset_days, due_day, assignee_staff_id, how_to, claude_skill, checklist, replaces_template_item_id, replaces_account_id, replaces_account_kind")
    .eq("client_id", clientId)
    .eq("active", true)
    .returns<(TaskRow & { replaces_template_item_id: string | null; replaces_account_id: string | null; replaces_account_kind: "intake" | "categorize" | "reconcile" | null })[]>();
  const replacedTemplate = new Set((extras ?? []).map((e) => e.replaces_template_item_id).filter(Boolean));
  const replacedAccount = new Set((extras ?? []).filter((e) => e.replaces_account_id).map((e) => `${e.replaces_account_id}:${e.replaces_account_kind}`));

  // 1. The master checklist.
  const oneOffTemplateItemIds: string[] = [];
  if (templateId) {
    const { data: templateItems } = await supabase
      .from("close_checklist_template_items")
      .select("id, phase, title, sort_order, frequency, only_months, anchor_date, once_month, role, due_basis, due_offset_days, due_day, assignee_staff_id, how_to, claude_skill, checklist")
      .eq("template_id", templateId)
      .order("sort_order")
      .returns<TaskRow[]>();
    for (const item of templateItems ?? []) {
      if (replacedTemplate.has(item.id)) continue;
      const n = pushTask(item, "template");
      if (item.frequency === "one_off" && !item.once_month && n > 0) oneOffTemplateItemIds.push(item.id);
    }
  }

  // 2. One intake step and one reconcile step per account.
  const { data: accounts } = await supabase
    .from("client_financial_accounts")
    .select("id, name, last4, statement_source, statement_day, categorize_day, close_day, how_to, claude_skill, source_url")
    .eq("client_id", clientId)
    .eq("active", true)
    .order("sort_order")
    .order("name")
    .returns<
      {
        id: string;
        name: string;
        last4: string | null;
        statement_source: "bank_feed" | "we_fetch" | "client_sends" | "platform" | "other";
        statement_day: number | null;
        categorize_day: number | null;
        close_day: number | null;
        how_to: string | null;
        claude_skill: string | null;
        source_url: string | null;
      }[]
    >();

  const accountList = (accounts ?? []).slice(0, 79);
  accountList.forEach((a, index) => {
    const label = `${a.name}${a.last4 && !a.name.includes(a.last4) ? ` (…${a.last4})` : ""}`;
    const intakeTitle =
      a.statement_source === "bank_feed"
        ? `Check ${label} imported by QBO`
        : a.statement_source === "we_fetch"
          ? `Fetch ${label} statement from the client's bank account`
          : a.statement_source === "client_sends"
          ? `Statement received from client: ${label}`
          : `Get ${label} statement/report`;
    const howTo = [a.how_to, a.source_url].filter(Boolean).join("\n") || null;
    if (!replacedAccount.has(`${a.id}:intake`)) newItems.push({
      source_account_id: a.id,
      source_account_kind: "intake",
      phase: "Monthly Bookkeeping",
      title: intakeTitle,
      sort_order: 10 + index,
      role: "preparer",
      due_date: dueFor("Monthly Bookkeeping", "statement", 0, a.statement_day, a.categorize_day, a.close_day),
      how_to: howTo,
      claude_skill: a.claude_skill,
    });
    if (!replacedAccount.has(`${a.id}:categorize`)) newItems.push({
      source_account_id: a.id,
      source_account_kind: "categorize",
      phase: "Monthly Bookkeeping",
      title: `Categorize ${label}`,
      sort_order: 300 + index,
      role: "preparer",
      due_date: dueFor("Monthly Bookkeeping", "categorize", 0, a.statement_day, a.categorize_day, a.close_day),
      how_to: null,
      claude_skill: null,
    });
    if (!replacedAccount.has(`${a.id}:reconcile`)) newItems.push({
      source_account_id: a.id,
      source_account_kind: "reconcile",
      phase: "Monthly Bookkeeping",
      title: `Reconcile ${label}`,
      sort_order: 400 + index,
      role: "preparer",
      due_date: dueFor("Monthly Bookkeeping", "close", 0, a.statement_day, a.categorize_day, a.close_day),
      how_to: null,
      claude_skill: null,
      checklist: [
        { text: "Review and fix all outstanding transactions before the month-end date that are not A/R or A/P related (potential duplicates)", done: false },
        { text: "Reconcile all accounts", done: false },
      ],
    });
  });
  if (accountList.length === 0) {
    newItems.push({
      phase: "Monthly Bookkeeping",
      title: "Reconcile all bank, credit card and loan accounts (no accounts are listed for this client yet)",
      sort_order: 400,
      role: "preparer",
      due_date: dueFor("Monthly Bookkeeping", "close", 0),
      how_to: null,
      claude_skill: null,
    });
  }

  // 3. Tasks specific to this client.
  const spentOneOffIds: string[] = [];
  for (const extra of extras ?? []) {
    const n = pushTask(extra, "extra");
    if (extra.frequency === "one_off" && n > 0) spentOneOffIds.push(extra.id);
  }

  // Categories marked "not relevant" for this client get no tasks.
  const { data: skipRows } = await supabase.from("client_category_skips").select("category").eq("client_id", clientId);
  const skipped = new Set((skipRows ?? []).map((r) => r.category as string));
  const itemsToInsert = newItems.filter((i) => !skipped.has(i.phase));

  if (itemsToInsert.length > 0) {
    const { error: itemsError } = await supabase.from("close_checklist_items").insert(
      itemsToInsert.map((item) => ({ close_id: close.id, ...item })),
    );
    if (itemsError) throw new Error(`Close started but its checklist couldn't be built: ${itemsError.message}`);
  }

  // One-off tasks have now been used; switch them off so they don't repeat.
  if (spentOneOffIds.length > 0) await supabase.from("client_close_extra_tasks").update({ active: false }).in("id", spentOneOffIds);
  if (oneOffTemplateItemIds.length > 0) await supabase.from("close_checklist_template_items").delete().in("id", oneOffTemplateItemIds);

  revalidatePath("/close-tracker");
  revalidatePath(`/close-tracker/${clientId}`);
}

/** When the bookkeeping steps are all done, ticks the month-end box on the tax remittance dashboard. */
async function autoMonthEnd(supabase: Awaited<ReturnType<typeof createClient>>, closeId: string, clientId: string, staff: { id: string; full_name: string } | null) {
  if (!staff) return;
  const [{ data: close }, { data: client }] = await Promise.all([
    supabase.from("client_closes").select("month_date").eq("id", closeId).maybeSingle(),
    supabase.from("clients").select("display_name, auto_month_end, month_end_freq, month_end_anchor, month_end_annual_month").eq("id", clientId).maybeSingle(),
  ]);
  if (!close || !client) return;
  if (!client.auto_month_end) return; // only clients whose tracker has been fully imported tick automatically
  const [year, month] = String(close.month_date).split("-").map(Number);
  const closeMonth = MONTHS[month - 1];
  if (!monthEndApplies({ freq: client.month_end_freq, anchor: client.month_end_anchor, annualMonth: client.month_end_annual_month ?? "" }, closeMonth)) return;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
  if (today <= new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)) return;
  const { data: existing } = await supabase
    .from("remit_cells")
    .select("filed_date")
    .eq("client_id", clientId)
    .eq("year", year)
    .eq("month", closeMonth)
    .eq("field_type", "monthend")
    .maybeSingle();
  if (existing?.filed_date) return;
  const { error } = await supabase
    .from("remit_cells")
    .upsert({ client_id: clientId, year, month: closeMonth, field_type: "monthend", filed_date: today, filed_staff_id: staff.id, updated_at: new Date().toISOString() }, { onConflict: "client_id,year,month,field_type" });
  if (error) return;
  await supabase.from("remit_audit_log").insert({
    staff_id: staff.id,
    staff_name: staff.full_name,
    action: "Month-end complete",
    client_id: clientId,
    client_name: client.display_name,
    month: closeMonth,
    field_type: "monthend",
    detail: today + " (automatic: all bookkeeping steps done in the Close Tracker)",
  });
  revalidatePath("/tax-remittance");
}

export async function toggleChecklistItem(itemId: string, closeId: string, clientId: string, done: boolean): Promise<{ error?: string }> {
  const supabase = await createClient();
  if (await closeIsLocked(supabase, closeId)) return { error: LOCKED_MESSAGE };
  if (done) {
    const { data: item } = await supabase.from("close_checklist_items").select("checklist").eq("id", itemId).maybeSingle();
    const steps = (item?.checklist as { done: boolean }[] | null) ?? [];
    if (steps.some((s) => !s.done)) return { error: "Tick every sub-step first. The task can only be completed once they are all done." };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: staff } = user
    ? await supabase.from("staff").select("id, full_name").eq("auth_user_id", user.id).maybeSingle()
    : { data: null };

  await supabase
    .from("close_checklist_items")
    .update({
      is_done: done,
      done_by: done ? (staff?.id ?? null) : null,
      done_at: done ? new Date().toISOString() : null,
    })
    .eq("id", itemId);

  // If every item on the close is now done, flip the close itself to done;
  // if any item gets unchecked, drop it back to in_progress.
  const { data: allItems } = await supabase
    .from("close_checklist_items")
    .select("is_done, phase")
    .eq("close_id", closeId);
  const { data: skipRows } = await supabase.from("client_category_skips").select("category").eq("client_id", clientId);
  const skippedCats = new Set((skipRows ?? []).map((r) => r.category as string));
  const items = (allItems ?? []).filter((i) => !skippedCats.has(i.phase));

  if (done && readyForReview(allItems ?? [], skippedCats)) await autoMonthEnd(supabase, closeId, clientId, staff as { id: string; full_name: string } | null);

  const allDone = items.length > 0 && items.every((i) => i.is_done);
  const nextStatus: CloseStatus = allDone ? "done" : "in_progress";

  await supabase
    .from("client_closes")
    .update({
      status: nextStatus,
      completed_at: allDone ? new Date().toISOString() : null,
    })
    .eq("id", closeId);

  revalidatePath("/close-tracker");
  revalidatePath(`/close-tracker/${clientId}`);
  revalidatePath("/docket");
  return {};
}

/** Admin only: reopens a closed month so it can be edited again. */
export async function reopenClose(closeId: string, clientId: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: staff } = user ? await supabase.from("staff").select("role").eq("auth_user_id", user.id).maybeSingle() : { data: null };
  if (staff?.role !== "admin") return { error: "Only an admin can reopen a closed month." };
  const { error } = await supabase.from("client_closes").update({ status: "in_progress", completed_at: null }).eq("id", closeId);
  if (error) return { error: error.message };
  revalidatePath("/close-tracker");
  revalidatePath(`/close-tracker/${clientId}`);
  return {};
}

export async function setCloseAssignment(
  closeId: string,
  clientId: string,
  field: "preparer_staff_id" | "reviewer_staff_id",
  staffId: string | null,
) {
  const supabase = await createClient();
  await supabase
    .from("client_closes")
    .update({ [field]: staffId })
    .eq("id", closeId);

  revalidatePath(`/close-tracker/${clientId}`);
}
