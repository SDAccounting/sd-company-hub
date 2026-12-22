import { claudeFolderNote } from "@/lib/claude-folder";

export type Frequency = "monthly" | "biweekly" | "weekly" | "quarterly" | "annually" | "one_off";

export const FREQUENCIES: { value: Frequency; label: string }[] = [
  { value: "monthly", label: "Monthly" },
  { value: "biweekly", label: "Biweekly" },
  { value: "weekly", label: "Weekly (e.g. payroll)" },
  { value: "quarterly", label: "Quarterly" },
  { value: "annually", label: "Annually" },
  { value: "one_off", label: "One-off" },
];

/** The merged Transaction Review + Account Reconciliation category. */
export const RECON_PHASE = "Transaction Review & Reconciliation";

export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Phases in checklist order, with where a new task in that phase starts. */
export const CLOSE_PHASES: { name: string; start: number }[] = [
  { name: "Transaction Review & Reconciliation", start: 210 },
  { name: "Payroll", start: 900 },
  { name: "Final Review", start: 650 },
  { name: "Additional Items", start: 900 },
];

export interface ScheduledTask {
  title: string;
  frequency: Frequency;
  only_months: number[] | null;
  anchor_date: string | null; // YYYY-MM-DD
  once_month: string | null; // YYYY-MM-01
}

/** Short human description, e.g. "Quarterly: Mar, Jun, Sep, Dec". */
export function describeSchedule(t: Pick<ScheduledTask, "frequency" | "only_months" | "anchor_date" | "once_month">): string {
  const months = (t.only_months ?? []).map((m) => MONTH_NAMES[m - 1]).filter(Boolean).join(", ");
  switch (t.frequency) {
    case "monthly":
      return "Monthly";
    case "quarterly":
      return months ? `Quarterly: ${months}` : "Quarterly";
    case "annually":
      return months ? `Annually: ${months}` : "Annually";
    case "weekly":
      return t.anchor_date ? `Weekly from ${t.anchor_date}` : "Weekly";
    case "biweekly":
      return t.anchor_date ? `Biweekly from ${t.anchor_date}` : "Biweekly";
    case "one_off":
      return t.once_month ? `One-off: ${t.once_month.slice(0, 7)}` : "One-off: next close";
  }
}

/** The step titles this task produces in the close for monthDate (YYYY-MM-01). */
export function expandForMonth(t: ScheduledTask, monthDate: string): string[] {
  const [year, month] = monthDate.split("-").map(Number);
  switch (t.frequency) {
    case "monthly":
      return [t.title];
    case "quarterly":
    case "annually": {
      const months = t.only_months && t.only_months.length > 0 ? t.only_months : t.frequency === "quarterly" ? [3, 6, 9, 12] : [];
      return months.length === 0 || months.includes(month) ? [t.title] : [];
    }
    case "one_off":
      return !t.once_month || t.once_month === monthDate ? [t.title] : [];
    case "weekly":
    case "biweekly": {
      if (!t.anchor_date) return [t.title];
      const step = t.frequency === "weekly" ? 7 : 14;
      const [ay, am, ad] = t.anchor_date.split("-").map(Number);
      const anchor = Date.UTC(ay, am - 1, ad);
      const out: string[] = [];
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      for (let d = 1; d <= daysInMonth; d++) {
        const diff = Math.round((Date.UTC(year, month - 1, d) - anchor) / 86400000);
        if (diff % step === 0) out.push(`${t.title} (${MONTH_NAMES[month - 1]} ${d})`);
      }
      return out;
    }
  }
}

/**
 * What a task puts on the close for monthDate. Weekly and biweekly tasks fall on real dates in
 * the month the close is worked in (the month after the statements), each due on its own date;
 * everything else is one step whose due date comes from the task's due setting (due = null).
 */
export function occurrencesForClose(t: ScheduledTask, monthDate: string): { title: string; due: string | null }[] {
  if ((t.frequency === "weekly" || t.frequency === "biweekly") && t.anchor_date) {
    const [y, m] = monthDate.split("-").map(Number);
    const year = m === 12 ? y + 1 : y;
    const month = m === 12 ? 1 : m + 1; // 1-12, the working month
    const step = t.frequency === "weekly" ? 7 : 14;
    const [ay, am, ad] = t.anchor_date.split("-").map(Number);
    const anchor = Date.UTC(ay, am - 1, ad);
    const out: { title: string; due: string | null }[] = [];
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const diff = Math.round((Date.UTC(year, month - 1, d) - anchor) / 86400000);
      if (diff % step === 0) {
        out.push({ title: `${t.title} (${MONTH_NAMES[month - 1]} ${d})`, due: `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}` });
      }
    }
    return out;
  }
  return expandForMonth(t, monthDate).map((title) => ({ title, due: null }));
}

export type DueBasis = "statement" | "categorize" | "close" | "fixed_day";
export type TaskRole = "preparer" | "reviewer";

export const DUE_BASIS_LABEL: Record<DueBasis, string> = {
  statement: "Statement date",
  categorize: "Categorize-by date",
  close: "Close-by date",
  fixed_day: "A set day of the month",
};

/** Which date a task hangs off when none is chosen. */
export function defaultDueBasis(phase: string): DueBasis {
  if (phase === "Intake") return "statement";
  if (phase === "Pre-Close" || phase === RECON_PHASE) return "categorize";
  return "close";
}

/** Skills staff can run in Claude for a task; the task shows "Use the <skill> skill". */
export const CLAUDE_SKILLS: string[] = [
  "rbc-business-statement-to-qbo",
  "rbc-avion-visa-statement-to-qbo",
  "rbc-business-cashback-mastercard",
  "credit-card-statement-to-qbo",
  "cibc-statement-to-qbo",
  "cibc-visa-statement-to-qbo",
  "td-visa-statement-to-qbo",
  "scotia-business-statement-to-qbo",
  "capital-one-mastercard-statement-to-qbo",
  "amex-gold-rewards-statement-to-qbo",
  "triangle-mastercard-statement-to-qbo",
  "stripe-squarespace-invoice",
  "shopify-payments-invoice",
  "paypal-sales-invoice",
  "paypal-journal-entry",
  "growthpod-deel-transaction-import",
  "payroll-journal-entry",
  "vehicle-journal-entry",
  "year-end-review",
  "meals-tax-setup",
];

function clampDay(year: number, month: number, day: number): number {
  return Math.min(day, new Date(year, month, 0).getDate());
}

/**
 * Due date (YYYY-MM-DD) for a close of closeMonth (the month the statements
 * are dated in). The statement date falls in that month; categorize-by and
 * close-by fall in the month after.
 */
export function dueDate(closeMonth: string, basis: DueBasis, day: number, offsetDays = 0): string {
  const [y, m] = closeMonth.split("-").map(Number);
  let year = y;
  let month = m; // 1-12
  if (basis !== "statement") {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  const d = new Date(year, month - 1, clampDay(year, month, day) + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 1 -> "1st", 22 -> "22nd", 26 -> "26th". */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return n + "th";
  return n + (["th", "st", "nd", "rd"][n % 10] ?? "th");
}

/** Opens a new Claude chat that already asks for the skill, for the given context. */
export function claudeSkillLink(skill: string, context?: string, folderUrl?: string | null): string {
  const prompt = `Use the ${skill} skill${context ? ` for ${context}` : ""}.${claudeFolderNote(folderUrl)}`;
  return "https://claude.ai/new?q=" + encodeURIComponent(prompt);
}
