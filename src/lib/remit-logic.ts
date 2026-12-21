// The remittance tracker's rules, ported from the standalone dashboard.
// Pure functions: used by the server (to build the page) and the browser (to
// recolour a row the moment a stage is ticked).

import { MONTHS, REMIT_TYPES, type RemitType } from "@/lib/remit";

export interface StageStamp {
  date: string;
  by: string | null; // staff id
}

export interface CellData {
  prereviewBy: string | null;
  filed: StageStamp | null;
  paid: StageStamp | null;
  notified: StageStamp | null;
  approvedBy: string | null;
  approvedDate: string | null;
  /** Closed out by the old dashboard's bulk backlog clear; counts as complete. */
  autoCleared: boolean;
  /** The client hasn't paid or approved yet: stays open, but stops the daily reminders. */
  clientHold: boolean;
  /** Workflow emails already sent (reset when the step they announced is undone). */
  reviewEmailSent: boolean;
  approvalEmailSent: boolean;
  nil: boolean;
  nilConf: string;
  amount: number | null;
  note: string;
  proof: string | null;
}

export const EMPTY_CELL: CellData = {
  prereviewBy: null,
  filed: null,
  paid: null,
  notified: null,
  approvedBy: null,
  approvedDate: null,
  autoCleared: false,
  clientHold: false,
  reviewEmailSent: false,
  approvalEmailSent: false,
  nil: false,
  nilConf: "",
  amount: null,
  note: "",
  proof: null,
};

/** Per client + type: the schedule facts that change which stages apply. */
export interface TypeSetup {
  months: string[];
  wePay: boolean;
  weFile: boolean;
}

export type CellStatus = "complete" | "partial" | "outstanding";

export const NIL_TYPES = ["etd"];

// ETD (15th, 10th, 25th) are always "we file"; for year-end the stage names change.
export function stagesFor(type: RemitType, setup: TypeSetup, cell: CellData) {
  const isYE = type.key === "ye";
  const isNil = cell.nil;
  const canPay = type.canPay && setup.wePay;
  return {
    isYE,
    isNil,
    needFiled: !isNil && (isYE || setup.weFile),
    needPaid: !isNil && (isYE || canPay),
    needNotified: true,
    canPay,
  };
}

/** All the work is done; only final approval is left. */
export function workDone(type: RemitType, setup: TypeSetup, cell: CellData): boolean {
  const s = stagesFor(type, setup, cell);
  if (s.needFiled && !cell.filed) return false;
  if (s.needPaid && !cell.paid) return false;
  if (!cell.notified) return false;
  return true;
}

export const isApprovedCell = (cell: CellData) => !!cell.approvedBy || cell.autoCleared;

export function isComplete(type: RemitType, setup: TypeSetup, cell: CellData): boolean {
  if (cell.autoCleared) return true;
  return workDone(type, setup, cell) && !!cell.approvedBy;
}

export function cellStatus(type: RemitType, setup: TypeSetup, cell: CellData): CellStatus {
  if (isComplete(type, setup, cell)) return "complete";
  const any = cell.filed || cell.paid || cell.notified || isApprovedCell(cell);
  return any ? "partial" : "outstanding";
}

/**
 * Year-end appears for six months after the client's year-end month, until it is
 * complete. Returns the year-end month the work is recorded against, or null.
 * `cellFor` looks up the year-end cell (always recorded in the year-end month).
 */
export function yeStateMonth(
  yeMonth: string | undefined,
  viewMonth: string,
  hasStarted: boolean,
): string | null {
  if (!yeMonth) return null;
  const yeIdx = MONTHS.indexOf(yeMonth as (typeof MONTHS)[number]);
  const mIdx = MONTHS.indexOf(viewMonth as (typeof MONTHS)[number]);
  if (yeIdx < 0 || mIdx < 0) return null;
  const diff = (mIdx - yeIdx + 12) % 12;
  if (diff < 1) return null; // starts the month after year-end
  if (diff <= 6) return yeMonth;
  return hasStarted ? yeMonth : null; // beyond six months only if work has begun
}

export const TYPE_ORDER = ["etd", "etd_10", "etd_b", "hst", "hst_inst", "pst", "wsib", "eht", "qpp", "corp", "ye", "t4", "t4a", "t5", "t5018"];
export const TYPE_BY_KEY = new Map(REMIT_TYPES.map((t) => [t.key, t]));

export function dueLabel(key: string): string {
  if (key === "etd") return "Due the 15th";
  if (key === "etd_10") return "Due the 10th";
  if (key === "etd_b") return "Due the 25th";
  return "";
}

/** Label for each stage, which changes for year-end returns. */
export function stageLabels(key: string) {
  if (key === "ye") return { filed: "Sent file to accountant", paid: "Filed", notified: "Received & posted YEJE" };
  return { filed: "Filed", paid: "Paid", notified: "Client notified" };
}
