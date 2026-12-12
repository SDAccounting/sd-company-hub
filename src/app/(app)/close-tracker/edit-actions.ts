"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { LOCKED_MESSAGE, closeIsLocked } from "@/lib/close-flow";
import { loadCategories } from "@/lib/close-categories";
import { itemsForTask, makeDueFor, type TaskRow } from "@/lib/close-build";
import { type DueBasis, type Frequency, type TaskRole } from "@/lib/close-schedule";

/** Save a client's month-end review profile (shown on the close page and sent to Claude with the review). */
export async function saveReviewProfile(clientId: string, text: string): Promise<{ error?: string }> {
  const supabase = await createClient();
  const value = text.trim();
  const { data, error } = await supabase.from("clients").update({ review_profile: value === "" ? null : value }).eq("id", clientId).select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "You don't have permission to edit this client." };
  revalidatePath(`/close-tracker/${clientId}`);
  return {};
}

export type TaskScope =
  | { kind: "template" }
  | { kind: "extra"; clientId: string }
  | { kind: "close"; closeId: string; clientId: string };

export interface TaskInput {
  phase: string;
  title: string;
  frequency: Frequency;
  only_months: number[] | null;
  anchor_date: string | null;
  once_month: string | null;
  role: TaskRole;
  due_basis: DueBasis | null;
  due_offset_days: number;
  due_day: number | null; // used when due_basis is fixed_day
  assignee_staff_id: string | null; // a specific person; null = whoever is the close's preparer/reviewer
  due_date: string | null; // only for a started close
  how_to: string | null;
  claude_skill: string | null;
  checklist?: string[] | null; // the task's sub-steps, one per line
  applyToSeries?: boolean; // close page only: also change (or create) the standing task, so it holds for future months
}

type Result = { error?: string };

const TABLE = {
  template: "close_checklist_template_items",
  extra: "client_close_extra_tasks",
  close: "close_checklist_items",
} as const;

async function defaultTemplateId(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data } = await supabase.from("close_checklist_templates").select("id").eq("is_default", true).maybeSingle();
  return data?.id as string | undefined;
}

function ownerColumn(scope: TaskScope, templateId?: string): [string, string] {
  if (scope.kind === "template") return ["template_id", templateId ?? ""];
  if (scope.kind === "extra") return ["client_id", scope.clientId];
  return ["close_id", scope.closeId];
}

function refresh(scope: TaskScope) {
  revalidatePath("/close-tracker", "layout");
  if (scope.kind !== "template") revalidatePath(`/close-tracker/${scope.clientId}`);
}

export async function saveTask(scope: TaskScope, id: string | null, input: TaskInput): Promise<Result> {
  const title = input.title.trim();
  if (!title) return { error: "Give the task a name." };
  const supabase = await createClient();
  if (scope.kind === "close" && (await closeIsLocked(supabase, scope.closeId))) return { error: LOCKED_MESSAGE };
  const table = TABLE[scope.kind];
  const templateId = scope.kind === "template" ? await defaultTemplateId(supabase) : undefined;
  if (scope.kind === "template" && !templateId) return { error: "No default template found." };

  const steps = (input.checklist ?? []).map((s) => s.trim()).filter(Boolean);
  let checklist: unknown = undefined; // left alone when the caller didn't send steps
  if (input.checklist !== undefined) {
    if (scope.kind === "close") {
      // A live task keeps each step's tick, matched by wording.
      let before: { text: string; done: boolean }[] = [];
      if (id) {
        const { data } = await supabase.from("close_checklist_items").select("checklist").eq("id", id).maybeSingle();
        before = (data?.checklist as { text: string; done: boolean }[] | null) ?? [];
      }
      checklist = steps.length > 0 ? steps.map((text) => ({ text, done: before.find((b) => b.text === text)?.done ?? false })) : null;
    } else {
      checklist = steps.length > 0 ? steps : null;
    }
  }
  const common = {
    role: input.role,
    assignee_staff_id: input.assignee_staff_id || null,
    how_to: input.how_to?.trim() || null,
    claude_skill: input.claude_skill || null,
    ...(checklist !== undefined ? { checklist } : {}),
  };
  const schedule =
    scope.kind === "close"
      ? { ...common, due_date: input.due_date || null }
      : {
          ...common,
          due_basis: input.due_basis || null,
          due_offset_days: Number.isFinite(input.due_offset_days) ? input.due_offset_days : 0,
          due_day: input.due_basis === "fixed_day" ? Math.min(31, Math.max(1, Math.round(input.due_day ?? 1))) : null,
          frequency: input.frequency,
          only_months: input.only_months && input.only_months.length > 0 ? input.only_months : null,
          anchor_date: input.anchor_date || null,
          once_month: input.once_month || null,
        };

  // New task goes at the end of its phase; a task moved to another phase does too.
  let existingPhase: string | null = null;
  if (id) {
    const { data } = await supabase.from(table).select("phase").eq("id", id).maybeSingle();
    existingPhase = data?.phase ?? null;
  }
  let sortOrder: number | undefined;
  if (!id || existingPhase !== input.phase) {
    const [ownerCol, ownerVal] = ownerColumn(scope, templateId);
    const { data: rows } = await supabase
      .from(table)
      .select("sort_order")
      .eq("phase", input.phase)
      .eq(ownerCol, ownerVal)
      .order("sort_order", { ascending: false })
      .limit(1);
    const fallback = (await loadCategories(supabase)).find((c) => c.name === input.phase)?.sort_start ?? 900;
    sortOrder = rows && rows.length > 0 ? rows[0].sort_order + 10 : fallback;
  }

  let titleOverride: string | undefined; // a repeating weekly task keeps its dated name
  // Close page edits that also change the standing task behind it ("apply to every future month"),
  // or add a new repeating task from the close page.
  if (scope.kind === "close" && input.applyToSeries) {
    // Standing tasks are admin/manager-only under RLS, but any staff member who can open this close
    // may repeat a task from here. Check they can see the close, then write the standing task as the server.
    const { data: visible } = await supabase.from("client_closes").select("id").eq("id", scope.closeId).maybeSingle();
    if (!visible) return { error: "You don't have access to this close." };
    const admin = createAdminClient();
    const seriesTitle = title.replace(/\s\([A-Z][a-z]{2} \d{1,2}\)$/, ""); // weekly steps carry a date after the name
    const seriesRow = {
      phase: input.phase,
      title: seriesTitle,
      role: input.role,
      assignee_staff_id: input.assignee_staff_id || null,
      how_to: input.how_to?.trim() || null,
      claude_skill: input.claude_skill || null,
      checklist: steps.length > 0 ? steps : null,
      due_basis: input.due_basis || null,
      due_offset_days: Number.isFinite(input.due_offset_days) ? input.due_offset_days : 0,
      due_day: input.due_basis === "fixed_day" ? Math.min(31, Math.max(1, Math.round(input.due_day ?? 1))) : null,
      frequency: input.frequency,
      only_months: input.only_months && input.only_months.length > 0 ? input.only_months : null,
      anchor_date: input.anchor_date || null,
      once_month: input.once_month || null,
    };
    if (id) {
      const { data: item } = await supabase
        .from("close_checklist_items")
        .select("source_extra_id, source_template_item_id, source_account_id, source_account_kind, sort_order")
        .eq("id", id)
        .maybeSingle();
      if (item?.source_extra_id) {
        const { error } = await admin.from("client_close_extra_tasks").update(seriesRow).eq("id", item.source_extra_id);
        if (error) return { error: error.message };
      } else if (item) {
        // A master-checklist or account-generated task: give this client their own standing task that takes
        // over from it, so the task can repeat on its own schedule from now on.
        const { data: extra, error } = await admin
          .from("client_close_extra_tasks")
          .insert({
            client_id: scope.clientId,
            sort_order: item.sort_order,
            ...seriesRow,
            replaces_template_item_id: item.source_template_item_id ?? null,
            replaces_account_id: item.source_account_id ?? null,
            replaces_account_kind: item.source_account_kind ?? null,
          })
          .select("id, phase, title, sort_order, frequency, only_months, anchor_date, once_month, role, due_basis, due_offset_days, due_day, assignee_staff_id, how_to, claude_skill, checklist")
          .single<TaskRow>();
        if (error || !extra) return { error: error?.message ?? "Couldn't save the task." };
        const { data: close } = await supabase.from("client_closes").select("month_date").eq("id", scope.closeId).maybeSingle<{ month_date: string }>();
        const { data: client } = await supabase.from("clients").select("categorize_day, close_day").eq("id", scope.clientId).maybeSingle<{ categorize_day: number | null; close_day: number | null }>();
        const extraLink: Record<string, unknown> = { source_extra_id: extra.id };
        if (close) {
          const dueFor = makeDueFor(await loadCategories(supabase), close.month_date, client?.categorize_day ?? 7, client?.close_day ?? 25);
          const made = itemsForTask(extra, close.month_date, dueFor, "extra");
          // This task becomes the first occurrence; weekly/biweekly repeats add the rest of this month's.
          if (made.length > 0) titleOverride = made[0].title;
          if (made.length > 1) {
            const { error: insErr } = await supabase.from("close_checklist_items").insert(made.slice(1).map((m) => ({ close_id: scope.closeId, ...m })));
            if (insErr) return { error: insErr.message };
          }
        }
        const { error: linkErr } = await supabase.from("close_checklist_items").update(extraLink).eq("id", id);
        if (linkErr) return { error: linkErr.message };
      }
    } else {
      const { data: extra, error } = await admin
        .from("client_close_extra_tasks")
        .insert({ client_id: scope.clientId, sort_order: sortOrder, ...seriesRow })
        .select("id, phase, title, sort_order, frequency, only_months, anchor_date, once_month, role, due_basis, due_offset_days, due_day, assignee_staff_id, how_to, claude_skill, checklist")
        .single<TaskRow>();
      if (error || !extra) return { error: error?.message ?? "Couldn't save the task." };
      // Put this month's step(s) on the checklist right away.
      const { data: close } = await supabase.from("client_closes").select("month_date").eq("id", scope.closeId).maybeSingle<{ month_date: string }>();
      const { data: client } = await supabase.from("clients").select("categorize_day, close_day").eq("id", scope.clientId).maybeSingle<{ categorize_day: number | null; close_day: number | null }>();
      if (close) {
        const cats = await loadCategories(supabase);
        const dueFor = makeDueFor(cats, close.month_date, client?.categorize_day ?? 7, client?.close_day ?? 25);
        const made = itemsForTask(extra, close.month_date, dueFor, "extra");
        if (made.length > 0) {
          const { error: insErr } = await supabase.from("close_checklist_items").insert(made.map((m) => ({ close_id: scope.closeId, ...m })));
          if (insErr) return { error: insErr.message };
        }
      }
      refresh(scope);
      return {};
    }
  }

  if (id) {
    const { error } = await supabase
      .from(table)
      .update({ phase: input.phase, title: titleOverride ?? title, ...schedule, ...(sortOrder !== undefined ? { sort_order: sortOrder } : {}) })
      .eq("id", id);
    if (error) return { error: error.message };
  } else {
    const owner =
      scope.kind === "template" ? { template_id: templateId } : scope.kind === "extra" ? { client_id: scope.clientId } : { close_id: scope.closeId };
    const { error } = await supabase.from(table).insert({ ...owner, phase: input.phase, title, sort_order: sortOrder, ...schedule });
    if (error) return { error: error.message };
  }
  refresh(scope);
  return {};
}

export async function deleteTask(scope: TaskScope, id: string): Promise<Result> {
  const supabase = await createClient();
  if (scope.kind === "close" && (await closeIsLocked(supabase, scope.closeId))) return { error: LOCKED_MESSAGE };
  const { error } = await supabase.from(TABLE[scope.kind]).delete().eq("id", id);
  if (error) return { error: error.message };
  refresh(scope);
  return {};
}

/**
 * Drag-and-drop on a month's live checklist: put a task in a category, just before another task
 * (or at the end when beforeId is null). Only this month's checklist changes.
 */
export async function moveChecklistItem(closeId: string, clientId: string, itemId: string, phase: string, beforeId: string | null): Promise<Result> {
  const supabase = await createClient();
  if (await closeIsLocked(supabase, closeId)) return { error: LOCKED_MESSAGE };
  const { data: rows, error } = await supabase
    .from("close_checklist_items")
    .select("id, sort_order")
    .eq("close_id", closeId)
    .eq("phase", phase)
    .neq("id", itemId)
    .order("sort_order");
  if (error) return { error: error.message };
  const order = (rows ?? []).map((r) => r.id as string);
  const at = beforeId ? order.indexOf(beforeId) : -1;
  if (at >= 0) order.splice(at, 0, itemId);
  else order.push(itemId);
  const results = await Promise.all(
    order.map((id, i) => supabase.from("close_checklist_items").update({ sort_order: (i + 1) * 10, ...(id === itemId ? { phase } : {}) }).eq("id", id)),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) return { error: failed.error.message };
  revalidatePath(`/close-tracker/${clientId}`);
  return {};
}

/** Ticks one sub-step of a live task. */
export async function toggleChecklistStep(itemId: string, clientId: string, index: number, done: boolean): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("close_checklist_items").select("checklist, close_id, is_done").eq("id", itemId).maybeSingle();
  if (error) return { error: error.message };
  if (data?.close_id && (await closeIsLocked(supabase, data.close_id as string))) return { error: LOCKED_MESSAGE };
  const steps = (data?.checklist as { text: string; done: boolean }[] | null) ?? [];
  if (!steps[index]) return { error: "That step is gone." };
  steps[index] = { ...steps[index], done };
  // Unticking a sub-step of a finished task reopens the task.
  const reopen = !done && data?.is_done ? { is_done: false, done_by: null, done_at: null } : {};
  const { error: upErr } = await supabase.from("close_checklist_items").update({ checklist: steps, ...reopen }).eq("id", itemId);
  if (upErr) return { error: upErr.message };
  revalidatePath(`/close-tracker/${clientId}`);
  return {};
}

/** Marks a category as not relevant (or relevant again) for one client: it collapses on the close and isn't built into future closes. */
export async function setCategorySkipped(clientId: string, category: string, skipped: boolean): Promise<Result> {
  const supabase = await createClient();
  const { error } = skipped
    ? await supabase.from("client_category_skips").upsert({ client_id: clientId, category }, { onConflict: "client_id,category" })
    : await supabase.from("client_category_skips").delete().eq("client_id", clientId).eq("category", category);
  if (error) return { error: error.message };
  revalidatePath(`/close-tracker/${clientId}`);
  revalidatePath("/close-tracker");
  return {};
}
