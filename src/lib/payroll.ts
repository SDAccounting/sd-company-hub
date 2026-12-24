import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysISO, isTimeOffName } from "@/lib/timesheet";
import { fetchEntries, mondayOfISO, type ReportEntry } from "@/lib/timesheet-report";

// The payroll summary: daily and weekly hours for each employee, shared by the
// Payroll view of the timesheet report and its CSV export.

export interface PayrollRow {
  staffId: string;
  name: string;
  days: number[]; // Mon..Sun, everything paid that day
  leave: number[]; // Mon..Sun, the vacation / time off part of `days`
  worked: number;
  vacation: number;
  stat: number; // stat holiday hours: logged on the timesheet, otherwise calculated
  statBase: number | null; // worked + vacation hours in the 4 weeks before, when calculated
  total: number;
  signedOff: boolean;
}

export interface PayrollWeek {
  monday: string;
  sunday: string;
  holidays: string[]; // "Dec 25 Christmas Day"
  rows: PayrollRow[];
}

export interface PayrollTotal {
  name: string;
  worked: number;
  vacation: number;
  stat: number;
  total: number;
}

export interface Payroll {
  from: string; // Monday
  to: string; // Sunday
  weeks: PayrollWeek[];
  totals: PayrollTotal[];
}

const isStatEntry = (e: ReportEntry, holidays: Map<string, string>) =>
  !e.client_id && holidays.has(e.entry_date) && /stat\w*\s+holiday/i.test(e.note ?? "");

const holidayLabel = (iso: string, name: string) =>
  `${new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" })} ${name}`;

/** Whole Monday-to-Sunday weeks covering `from` to `to`. */
export async function loadPayroll(supabase: SupabaseClient, from: string, to: string): Promise<Payroll> {
  const start = mondayOfISO(from);
  const end = addDaysISO(mondayOfISO(to), 6);

  // Public holiday pay looks back over the 4 work weeks before the holiday week.
  const lookback = addDaysISO(start, -28);

  const [entries, staffRes, holidayRes, signoffRes] = await Promise.all([
    fetchEntries(supabase, { from: lookback, to: end }),
    supabase.from("staff").select("id, full_name, active, stat_pay").returns<{ id: string; full_name: string; active: boolean; stat_pay: boolean }[]>(),
    supabase.from("stat_holidays").select("holiday_date, name, paid").gte("holiday_date", lookback).lte("holiday_date", end).order("holiday_date").returns<{ holiday_date: string; name: string; paid: boolean }[]>(),
    supabase.from("timesheet_signoffs").select("staff_id, period_start, period_end").lte("period_start", end).gte("period_end", start).returns<{ staff_id: string; period_start: string; period_end: string }[]>(),
  ]);
  // A payroll figure that silently left something out would be paid wrong.
  const failed = staffRes.error ?? holidayRes.error ?? signoffRes.error;
  if (failed) throw new Error(failed.message);

  const real = entries.filter((e) => !e.is_sample);
  const holidays = new Map((holidayRes.data ?? []).map((h) => [h.holiday_date, h.paid ? h.name : `${h.name} (no stat pay)`]));
  const paidDates = (holidayRes.data ?? []).filter((h) => h.paid).map((h) => h.holiday_date);

  // Everyone active, plus anyone else who has hours in the period.
  const names = new Map((staffRes.data ?? []).filter((s) => s.active).map((s) => [s.id, s.full_name]));
  for (const e of real) if (e.entry_date >= start && !names.has(e.staff_id)) names.set(e.staff_id, e.staff?.full_name ?? "Unknown");
  const statEligible = new Set((staffRes.data ?? []).filter((s) => s.active && s.stat_pay).map((s) => s.id));
  const staff = [...names].filter(([, n]) => !/\(test\)/i.test(n)).sort((a, b) => a[1].localeCompare(b[1]));

  const weeks: PayrollWeek[] = [];
  for (let monday = start; monday <= end; monday = addDaysISO(monday, 7)) {
    const sunday = addDaysISO(monday, 6);
    const rows = staff.map(([staffId, name]): PayrollRow => {
      const days = [0, 0, 0, 0, 0, 0, 0];
      const leave = [0, 0, 0, 0, 0, 0, 0];
      let worked = 0;
      let vacation = 0;
      let stat = 0;
      for (const e of real) {
        if (e.staff_id !== staffId || e.entry_date < monday || e.entry_date > sunday) continue;
        const i = Math.round((Date.parse(e.entry_date) - Date.parse(monday)) / 86400000);
        const h = Number(e.hours);
        days[i] += h;
        if (isTimeOffName(e.timesheet_categories?.name)) {
          leave[i] += h;
          vacation += h;
        } else if (isStatEntry(e, holidays)) stat += h;
        else worked += h;
      }
      // Ontario formula: regular wages and vacation pay in the 4 work weeks before
      // the holiday week, divided by 20, for each holiday. In hours, so it holds
      // while the pay rate doesn't change.
      const holidayCount = paidDates.filter((d) => d >= monday && d <= sunday).length;
      let statBase: number | null = null;
      if (holidayCount > 0 && stat === 0 && statEligible.has(staffId)) {
        const from4 = addDaysISO(monday, -28);
        statBase = real
          .filter((e) => e.staff_id === staffId && e.entry_date >= from4 && e.entry_date < monday && !isStatEntry(e, holidays))
          .reduce((sum, e) => sum + Number(e.hours), 0);
        stat = (Math.round((statBase / 20) * 100) / 100) * holidayCount;
      }
      const signedOff = (signoffRes.data ?? []).some((s) => s.staff_id === staffId && s.period_start <= monday && s.period_end >= monday);
      return { staffId, name, days, leave, worked, vacation, stat, statBase, total: worked + vacation + stat, signedOff };
    });
    weeks.push({
      monday,
      sunday,
      holidays: [...holidays].filter(([d]) => d >= monday && d <= sunday).map(([d, n]) => holidayLabel(d, n)),
      rows,
    });
  }

  const totals = staff.map(([staffId, name]) => {
    const t: PayrollTotal = { name, worked: 0, vacation: 0, stat: 0, total: 0 };
    for (const w of weeks) {
      const r = w.rows.find((x) => x.staffId === staffId)!;
      t.worked += r.worked;
      t.vacation += r.vacation;
      t.stat += r.stat;
      t.total += r.total;
    }
    return t;
  });

  return { from: start, to: end, weeks, totals };
}

/** A day's hours without the vacation part, which only counts in the Vacation column. */
export const dayWorked = (r: PayrollRow, i: number) => r.days[i] - r.leave[i];

/** One row per employee for the whole period, for entering payroll. Skips anyone with nothing to pay. */
export function payrollSummaryCsv(p: Payroll): { headers: string[]; rows: unknown[][] } {
  const n = (x: number) => x.toFixed(2);
  return {
    headers: ["Employee", "Pay period start", "Pay period end", "Worked", "Vacation", "Stat holiday", "Total"],
    rows: p.totals.filter((t) => t.total > 0).map((t) => [t.name, p.from, p.to, n(t.worked), n(t.vacation), n(t.stat), n(t.total)]),
  };
}

/** CSV rows: each employee's weeks, then their total for the period. */
export function payrollCsv(p: Payroll): { headers: string[]; rows: unknown[][] } {
  const headers = ["Employee", "Week start", "Week end", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Worked", "Vacation", "Stat holiday", "Total", "Vacation days", "Stat holidays in week", "Stat pay basis (hours, 4 weeks before)", "Signed off"];
  const n = (x: number) => x.toFixed(2);
  const rows: unknown[][] = [];
  for (const t of p.totals) {
    for (const w of p.weeks) {
      const r = w.rows.find((x) => x.name === t.name)!;
      const leaveDays = r.leave.flatMap((h, i) => (h ? [`${addDaysISO(w.monday, i)} (${n(h)})`] : []));
      rows.push([r.name, w.monday, w.sunday, ...r.days.map((_, i) => (!r.leave[i] ? n(dayWorked(r, i)) : dayWorked(r, i) ? `${n(dayWorked(r, i))} V` : "V")), n(r.worked), n(r.vacation), n(r.stat), n(r.total), leaveDays.join("; "), w.holidays.join("; "), r.statBase === null ? "" : n(r.statBase), r.signedOff ? "yes" : "no"]);
    }
    rows.push([`${t.name} total`, p.from, p.to, "", "", "", "", "", "", "", n(t.worked), n(t.vacation), n(t.stat), n(t.total), "", "", "", ""]);
  }
  return { headers, rows };
}
