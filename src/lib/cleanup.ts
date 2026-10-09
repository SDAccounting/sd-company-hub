import type { CleanupAccountKind, EngagementStatus } from "./types";

export const STATUS_OPTIONS: { value: EngagementStatus; label: string }[] = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "waiting_on_client", label: "Waiting on client" },
  { value: "on_hold", label: "On hold" },
  { value: "complete", label: "Complete" },
];

export const STATUS_LABEL: Record<EngagementStatus, string> = Object.fromEntries(
  STATUS_OPTIONS.map((s) => [s.value, s.label]),
) as Record<EngagementStatus, string>;

export const STATUS_STYLE: Record<EngagementStatus, string> = {
  not_started: "bg-slate-100 text-slate-500",
  in_progress: "bg-blue-100 text-blue-700",
  waiting_on_client: "bg-amber-100 text-amber-700",
  on_hold: "bg-slate-200 text-slate-600",
  complete: "bg-emerald-100 text-emerald-700",
};

export const ACCOUNT_KIND_LABEL: Record<CleanupAccountKind, string> = {
  bank: "Bank account",
  credit_card: "Credit card",
  loan: "Loan",
  line_of_credit: "Line of credit",
  hst: "HST",
  payroll: "Payroll",
  wsib: "WSIB",
  corporate_tax: "Corporate tax",
};

export function engagementTitle(e: { period_label: string; scope_label: string }) {
  return [e.period_label, e.scope_label].filter(Boolean).join(" · ");
}
