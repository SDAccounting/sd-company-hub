// Cleanup Ops money rules, kept in one place so the finance table, the
// commission page and the engagement page can never disagree. A faithful port
// of the old Cleanup Ops app's v_engagement_finance / v_commission_* views:
//
//  - net_fee = total fee - tax carve-out; commission is a percentage of it.
//  - Each payment is half the net (rounded to cents) once its date is filled in,
//    unless a "collected" override amount is entered (used for custom billing).
//  - "100% upfront" is stored as the SAME date in both payment fields, so the
//    two halves add up to the whole net.
//  - Commission is EARNED only once BOTH dates are present, and is credited to
//    the calendar quarter of the later one. Until then it's only "potential".
//  - Rate precedence: this engagement's rate, else the commission staff
//    member's personal rate, else the default rate.

export type BillingType = "fifty_fifty" | "upfront_100" | "custom";

export interface BillingRow {
  engagement_id: string;
  total_fee: number;
  tax_carveout: number;
  net_fee: number;
  billing_type: BillingType;
  deposit_paid_on: string | null;
  deposit_collected_override: number | null;
  balance_paid_on: string | null;
  balance_collected_override: number | null;
  commission_staff_id: string | null;
  commission_rate: number | null;
  carveout_confirmed: boolean;
  carveout_note: string | null;
  excluded_setup_fees: number;
}

export interface ExtraFeeRow {
  id: string;
  engagement_id: string;
  description: string;
  amount: number;
  tax_carveout: number;
  net_amount: number;
  agreed_on: string | null;
  invoiced_on: string | null;
  paid_on: string | null;
  commissionable: boolean;
  commission_rate: number | null;
  note: string | null;
}

export interface FinanceContext {
  defaultRate: number;
  staffRates: Map<string, number | null>;
}

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const has = (v: unknown) => v !== null && v !== undefined;

export function depositExpected(b: BillingRow): number {
  return has(b.deposit_collected_override) ? n(b.deposit_collected_override) : round2(n(b.net_fee) / 2);
}

export function balanceExpected(b: BillingRow): number {
  return has(b.balance_collected_override) ? n(b.balance_collected_override) : round2(n(b.net_fee) / 2);
}

export function depositCollected(b: BillingRow) {
  return b.deposit_paid_on ? depositExpected(b) : 0;
}

export function balanceCollected(b: BillingRow) {
  return b.balance_paid_on ? balanceExpected(b) : 0;
}

export function collected(b: BillingRow) {
  return depositCollected(b) + balanceCollected(b);
}

export function remaining(b: BillingRow) {
  return n(b.net_fee) - collected(b);
}

export function bothPaid(b: BillingRow | undefined) {
  return !!b && !!b.deposit_paid_on && !!b.balance_paid_on;
}

export function quarterOf(isoDate: string): string {
  const [y, m] = isoDate.split("-").map(Number);
  return `${y}-Q${Math.ceil(m / 3)}`;
}

/** The month a quarter's commission is paid: the month after the quarter closes. */
export function payableIn(quarter: string): string {
  const [y, q] = quarter.split("-Q").map(Number);
  const monthIndex = q * 3;
  const date = new Date(Date.UTC(y + Math.floor(monthIndex / 12), monthIndex % 12, 1));
  return date.toLocaleDateString("en-CA", { month: "long", year: "numeric", timeZone: "UTC" });
}

export function rateFor(ctx: FinanceContext, staffId: string | null, override: number | null): number {
  if (has(override)) return Number(override);
  const personal = staffId ? ctx.staffRates.get(staffId) : null;
  return has(personal) ? Number(personal) : ctx.defaultRate;
}

export function commissionPotential(b: BillingRow | undefined, ctx: FinanceContext): number {
  return b ? round2(rateFor(ctx, b.commission_staff_id, b.commission_rate) * n(b.net_fee)) : 0;
}

export function commissionEarned(b: BillingRow | undefined, ctx: FinanceContext): number {
  return bothPaid(b) ? commissionPotential(b, ctx) : 0;
}

export function commissionQuarter(b: BillingRow | undefined): string | null {
  if (!b || !bothPaid(b)) return null;
  return quarterOf([b.deposit_paid_on!, b.balance_paid_on!].sort().pop()!);
}

export function extraCollected(f: ExtraFeeRow) {
  return f.paid_on ? n(f.net_amount) : 0;
}

export function extraPotential(f: ExtraFeeRow, b: BillingRow | undefined, ctx: FinanceContext): number {
  if (!f.commissionable || !b?.commission_staff_id) return 0;
  return round2(n(f.net_amount) * rateFor(ctx, b.commission_staff_id, f.commission_rate ?? b.commission_rate));
}

export function extraEarned(f: ExtraFeeRow, b: BillingRow | undefined, ctx: FinanceContext): number {
  return f.paid_on ? extraPotential(f, b, ctx) : 0;
}

export const money = (v: number) =>
  v.toLocaleString("en-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
export const money2 = (v: number) =>
  v.toLocaleString("en-CA", { style: "currency", currency: "CAD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
