// Margin on each cleanup year: what was left of the fee after the labour that
// went into it. A port of the old app's v_hours_costed / v_engagement_cost /
// v_engagement_pricing views, run on the Hub's single set of timesheet hours.
//
//  - Each hour costs the person's hourly rate in force on the day it was
//    worked (latest rate with effective_from on or before that day), or the
//    fallback rate if they have none on file, times (1 + overhead loading).
//  - margin = (revenue - labour) / revenue, judged against the target and floor.

export interface CostRate {
  staff_id: string;
  hourly_cost: number;
  effective_from: string;
}

export interface PricingSettings {
  target: number;
  floor: number;
  defaultCost: number;
  uplift: number;
}

export type PricingFlag = "no_hours_logged" | "on_target" | "thin" | "underpriced";

export const DEFAULT_PRICING_SETTINGS: PricingSettings = { target: 0.5, floor: 0.35, defaultCost: 30, uplift: 0 };

export function settingsFrom(rows: { key: string; value: unknown }[] | null): PricingSettings {
  const get = (key: string, fallback: number) => {
    const row = rows?.find((r) => r.key === key);
    return row ? Number(row.value) : fallback;
  };
  return {
    target: get("target_margin_pct", DEFAULT_PRICING_SETTINGS.target),
    floor: get("margin_floor_pct", DEFAULT_PRICING_SETTINGS.floor),
    defaultCost: get("default_hourly_cost", DEFAULT_PRICING_SETTINGS.defaultCost),
    uplift: get("overhead_uplift_pct", DEFAULT_PRICING_SETTINGS.uplift),
  };
}

export function ratesByStaff(rates: CostRate[]): Map<string, CostRate[]> {
  const map = new Map<string, CostRate[]>();
  for (const r of rates) map.set(r.staff_id, [...(map.get(r.staff_id) ?? []), r]);
  for (const list of map.values()) list.sort((a, b) => b.effective_from.localeCompare(a.effective_from));
  return map;
}

export function hourlyCost(
  byStaff: Map<string, CostRate[]>,
  staffId: string,
  date: string,
  s: PricingSettings,
): { cost: number; isDefault: boolean } {
  const rate = (byStaff.get(staffId) ?? []).find((r) => r.effective_from <= date);
  const base = rate ? Number(rate.hourly_cost) : s.defaultCost;
  return { cost: Math.round(base * (1 + s.uplift) * 10000) / 10000, isDefault: !rate };
}

export interface YearPricing {
  engagementId: string;
  netFee: number;
  extrasNet: number;
  revenue: number;
  totalHours: number;
  labourCost: number | null;
  blendedCostRate: number | null;
  entriesOnDefaultRate: number;
  effectiveHourlyRate: number | null;
  grossMargin: number | null;
  marginPct: number | null;
  flag: PricingFlag;
  hoursBudgetAtTarget: number | null;
}

export function pricingForYear(
  engagementId: string,
  netFee: number,
  extrasNet: number,
  entries: { staff_id: string; entry_date: string; hours: number }[],
  byStaff: Map<string, CostRate[]>,
  s: PricingSettings,
): YearPricing {
  let totalHours = 0;
  let labour = 0;
  let onDefault = 0;
  for (const e of entries) {
    const h = Number(e.hours);
    const c = hourlyCost(byStaff, e.staff_id, e.entry_date, s);
    totalHours += h;
    labour += h * c.cost;
    if (c.isDefault) onDefault += 1;
  }
  const revenue = netFee + extrasNet;
  const hasHours = totalHours > 0;
  const marginPct = hasHours && revenue > 0 ? Math.round(((revenue - labour) / revenue) * 10000) / 10000 : null;
  const blended = hasHours ? Math.round((labour / totalHours) * 100) / 100 : null;

  let flag: PricingFlag = "no_hours_logged";
  if (marginPct !== null) flag = marginPct >= s.target ? "on_target" : marginPct >= s.floor ? "thin" : "underpriced";

  const budgetRate = blended ?? s.defaultCost;
  return {
    engagementId,
    netFee,
    extrasNet,
    revenue,
    totalHours,
    labourCost: hasHours ? labour : null,
    blendedCostRate: blended,
    entriesOnDefaultRate: onDefault,
    effectiveHourlyRate: hasHours ? Math.round((revenue / totalHours) * 100) / 100 : null,
    grossMargin: hasHours ? revenue - labour : null,
    marginPct,
    flag,
    hoursBudgetAtTarget: s.target < 1 && budgetRate > 0 ? Math.round(((revenue * (1 - s.target)) / budgetRate) * 10) / 10 : null,
  };
}

export const FLAG_LABEL: Record<PricingFlag, string> = {
  no_hours_logged: "No hours yet",
  on_target: "On target",
  thin: "Thin",
  underpriced: "Underpriced",
};

export const FLAG_STYLE: Record<PricingFlag, string> = {
  no_hours_logged: "bg-slate-100 text-slate-500",
  on_target: "bg-emerald-100 text-emerald-700",
  thin: "bg-amber-100 text-amber-700",
  underpriced: "bg-red-100 text-red-700",
};

export const pctText = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${(Number(v) * 100).toFixed(1)}%`);
