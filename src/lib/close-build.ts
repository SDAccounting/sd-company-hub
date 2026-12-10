import { basisForPhase, type CloseCategory } from "@/lib/close-categories";
import { dueDate, occurrencesForClose, type DueBasis, type Frequency, type TaskRole } from "@/lib/close-schedule";

/** A standing task (master template item or a client's own): what a close is built from. */
export type TaskRow = {
  id: string;
  phase: string;
  title: string;
  sort_order: number;
  role: TaskRole;
  due_basis: DueBasis | null;
  due_offset_days: number;
  due_day: number | null;
  assignee_staff_id: string | null;
  how_to: string | null;
  claude_skill: string | null;
  checklist: string[] | null;
  frequency: Frequency;
  only_months: number[] | null;
  anchor_date: string | null;
  once_month: string | null;
};

export type NewItem = {
  phase: string;
  title: string;
  sort_order: number;
  role: TaskRole;
  due_date: string | null;
  how_to: string | null;
  claude_skill: string | null;
  assignee_staff_id?: string | null;
  checklist?: { text: string; done: boolean }[] | null;
  source_extra_id?: string | null;
  source_template_item_id?: string | null;
  source_account_id?: string | null;
  source_account_kind?: "intake" | "categorize" | "reconcile" | null;
};

export type DueFor = (phase: string, basis: DueBasis | null, offset: number, stmtDay?: number | null, catDay?: number | null, closeDay?: number | null) => string;

/** The due-date calculator for one client's close: categories give each phase's usual date, the client's own days override. */
export function makeDueFor(cats: CloseCategory[], monthDate: string, categorizeDay: number, closeDay: number): DueFor {
  return (phase, basis, offset, stmtDay, catDay, closeDayOverride) => {
    const b = basis ?? basisForPhase(phase, cats);
    const day = b === "statement" ? (stmtDay ?? categorizeDay) : b === "categorize" ? (catDay ?? categorizeDay) : (closeDayOverride ?? closeDay);
    return dueDate(monthDate, b, day, offset);
  };
}

/** The live steps a standing task puts on the close for monthDate (none when it doesn't fall in that month). */
export function itemsForTask(row: TaskRow, monthDate: string, dueFor: DueFor, source: "extra" | "template"): NewItem[] {
  return occurrencesForClose(row, monthDate).map((o, i) => ({
    phase: row.phase,
    title: o.title,
    sort_order: row.sort_order + i,
    role: row.role,
    due_date: o.due ?? (row.due_basis === "fixed_day" && row.due_day ? dueDate(monthDate, "fixed_day", row.due_day, 0) : dueFor(row.phase, row.due_basis, row.due_offset_days)),
    how_to: row.how_to,
    claude_skill: row.claude_skill,
    assignee_staff_id: row.assignee_staff_id,
    checklist: row.checklist && row.checklist.length > 0 ? row.checklist.map((text) => ({ text, done: false })) : null,
    source_extra_id: source === "extra" ? row.id : null,
    source_template_item_id: source === "template" ? row.id : null,
  }));
}
