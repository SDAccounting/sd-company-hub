// The remittance types tracked in the Hub, in the order the old dashboard showed
// them. `tax` is the value stored in client_tax_accounts.tax_type; `key` is the
// short name the old dashboard used (and remit_cells.field_type still uses).

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
export type Month = (typeof MONTHS)[number];

export type RemitKind = "schedule" | "single" | "january";

export interface RemitType {
  key: string;
  tax: string;
  label: string;
  /** schedule = pick any months; single = one month (year-end); january = a yes/no for the January slips */
  kind: RemitKind;
  canPay: boolean;
  /** Shown under "Other applicable items" rather than as a main schedule. */
  other: boolean;
}

export const REMIT_TYPES: RemitType[] = [
  { key: "hst", tax: "hst", label: "HST", kind: "schedule", canPay: true, other: false },
  { key: "wsib", tax: "wsib", label: "WSIB", kind: "schedule", canPay: true, other: false },
  { key: "etd", tax: "payroll_remittance", label: "Source deductions (ETD, 15th)", kind: "schedule", canPay: true, other: false },
  { key: "ye", tax: "year_end", label: "Year-end", kind: "single", canPay: false, other: false },
  { key: "etd_b", tax: "etd_b", label: "Source deductions (ETD, 25th)", kind: "schedule", canPay: true, other: true },
  { key: "hst_inst", tax: "hst_instalment", label: "HST instalments", kind: "schedule", canPay: true, other: true },
  { key: "pst", tax: "pst", label: "PST / QST", kind: "schedule", canPay: true, other: true },
  { key: "eht", tax: "eht", label: "EHT", kind: "schedule", canPay: true, other: true },
  { key: "qpp", tax: "qpp", label: "QPP", kind: "schedule", canPay: true, other: true },
  { key: "corp", tax: "corporate_instalment", label: "Corporate instalments", kind: "schedule", canPay: true, other: true },
  { key: "t4", tax: "t4", label: "T4 (January)", kind: "january", canPay: false, other: true },
  { key: "t4a", tax: "t4a", label: "T4A (January)", kind: "january", canPay: false, other: true },
  { key: "t5", tax: "t5", label: "T5 (January)", kind: "january", canPay: false, other: true },
  { key: "t5018", tax: "t5018", label: "T5018 (January)", kind: "january", canPay: false, other: true },
];

export const REMIT_BY_KEY = new Map(REMIT_TYPES.map((t) => [t.key, t]));
export const REMIT_BY_TAX = new Map(REMIT_TYPES.map((t) => [t.tax, t]));

export const PRESETS: Record<string, Month[]> = {
  annual: ["Jan"],
  quarterly: ["Jan", "Apr", "Jul", "Oct"],
  monthly: [...MONTHS],
};

/** "Monthly", "Quarterly", "Annual" or "Custom", from the months picked. */
export function frequencyLabel(months: string[]): string {
  if (months.length === 0) return "";
  if (months.length === 12) return "Monthly";
  if (months.length === 4) return "Quarterly";
  if (months.length === 1) return "Annual";
  return "Custom";
}

export const sortMonths = (months: string[]): string[] => MONTHS.filter((m) => months.includes(m));

export const PAYROLL_FREQUENCIES = [
  { value: "weekly", label: "Weekly" },
  { value: "biweekly", label: "Biweekly" },
  { value: "semi-monthly", label: "Semi-monthly" },
  { value: "monthly", label: "Monthly" },
  { value: "other", label: "Other" },
];

export interface ScheduleRow {
  key: string;
  months: string[];
  wePay: boolean;
  weFile: boolean;
  accountNumber: string;
}
