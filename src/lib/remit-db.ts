import { EMPTY_CELL, type CellData } from "@/lib/remit-logic";

export interface CellRow {
  client_id: string;
  year: number;
  month: string;
  field_type: string;
  prereview_staff_id: string | null;
  filed_date: string | null;
  filed_staff_id: string | null;
  paid_date: string | null;
  paid_staff_id: string | null;
  notified_date: string | null;
  notified_staff_id: string | null;
  reviewed_date: string | null;
  reviewed_staff_id: string | null;
  auto_cleared: boolean;
  client_hold: boolean;
  review_email_sent: boolean;
  approval_email_sent: boolean;
  nil_confirmed: boolean;
  nil_conf_num: string | null;
  amount: number | string | null;
  note: string | null;
  filed_proof: string | null;
}

export const CELL_COLUMNS =
  "client_id, year, month, field_type, prereview_staff_id, filed_date, filed_staff_id, paid_date, paid_staff_id, notified_date, notified_staff_id, reviewed_date, reviewed_staff_id, auto_cleared, client_hold, review_email_sent, approval_email_sent, nil_confirmed, nil_conf_num, amount, note, filed_proof";

const stamp = (date: string | null, by: string | null) => (date ? { date, by } : null);

export function rowToCell(r: CellRow | null | undefined): CellData {
  if (!r) return { ...EMPTY_CELL };
  return {
    prereviewBy: r.prereview_staff_id,
    filed: stamp(r.filed_date, r.filed_staff_id),
    paid: stamp(r.paid_date, r.paid_staff_id),
    notified: stamp(r.notified_date, r.notified_staff_id),
    approvedBy: r.reviewed_staff_id,
    approvedDate: r.reviewed_date,
    autoCleared: r.auto_cleared,
    clientHold: r.client_hold,
    reviewEmailSent: !!r.review_email_sent,
    approvalEmailSent: !!r.approval_email_sent,
    nil: r.nil_confirmed,
    nilConf: r.nil_conf_num ?? "",
    amount: r.amount === null ? null : Number(r.amount),
    note: r.note ?? "",
    proof: r.filed_proof,
  };
}

