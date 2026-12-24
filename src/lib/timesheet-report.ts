import type { SupabaseClient } from "@supabase/supabase-js";
import { addDaysISO, isTimeOffName } from "@/lib/timesheet";

// Helpers for the admin timesheet reports.

export interface ReportEntry {
  id: string;
  entry_date: string;
  hours: number;
  note: string | null;
  is_sample: boolean;
  staff_id: string;
  client_id: string | null;
  category_id: string | null;
  engagement_id: string | null;
  staff: { full_name: string } | null;
  clients: { display_name: string } | null;
  timesheet_categories: { name: string } | null;
}

export interface ReportFilters {
  from: string;
  to: string;
  staffId?: string;
  clientId?: string; // a client id, or "internal" for non-client time
  categoryId?: string;
}

const SELECT =
  "id, entry_date, hours, note, is_sample, staff_id, client_id, category_id, engagement_id, staff(full_name), clients(display_name), timesheet_categories(name)";

/** Every matching entry, paging past the 1,000-row API limit. */
export async function fetchEntries(supabase: SupabaseClient, f: ReportFilters): Promise<ReportEntry[]> {
  const out: ReportEntry[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from("time_entries").select(SELECT).gt("hours", 0).gte("entry_date", f.from).lte("entry_date", f.to).order("entry_date").order("id");
    if (f.staffId) q = q.eq("staff_id", f.staffId);
    if (f.clientId === "internal") q = q.is("client_id", null);
    else if (f.clientId) q = q.eq("client_id", f.clientId);
    if (f.categoryId) q = q.eq("category_id", f.categoryId);
    const { data, error } = await q.range(from, from + 999).returns<ReportEntry[]>();
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Today's date in Toronto, as YYYY-MM-DD. */
export function torontoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
}

/** Monday of the week containing an ISO date. */
export function mondayOfISO(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sun
  return addDaysISO(iso, dow === 0 ? -6 : 1 - dow);
}

/** 1 = Monday ... 7 = Sunday */
export function isoWeekday(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export interface Schedule {
  weeklyHours: number;
  workdays: number[];
}

export const DEFAULT_SCHEDULE: Schedule = { weeklyHours: 40, workdays: [1, 2, 3, 4, 5] };

export const dailyExpected = (s: Schedule) => (s.workdays.length ? s.weeklyHours / s.workdays.length : 0);

export type DayStatus = "holiday" | "off" | "future" | "ok" | "light" | "none";

/** How a day looks against the person's schedule. */
export function dayStatus(date: string, hours: number, s: Schedule, holidays: Set<string>, today: string): DayStatus {
  if (holidays.has(date)) return "holiday";
  if (!s.workdays.includes(isoWeekday(date))) return hours > 0 ? "ok" : "off";
  if (date > today) return hours > 0 ? "ok" : "future";
  if (hours <= 0) return "none";
  return hours < dailyExpected(s) * 0.75 ? "light" : "ok";
}

/** Hours expected over a date range: working days that aren't stat holidays, up to and including `through`. */
export function expectedHours(from: string, to: string, s: Schedule, holidays: Set<string>, through?: string): number {
  const end = through && through < to ? through : to;
  let days = 0;
  for (let d = from; d <= end; d = addDaysISO(d, 1)) {
    if (s.workdays.includes(isoWeekday(d)) && !holidays.has(d)) days++;
  }
  return days * dailyExpected(s);
}

export type Bucket = "client" | "internal" | "timeoff";

export function bucketOf(e: ReportEntry): Bucket {
  if (isTimeOffName(e.timesheet_categories?.name)) return "timeoff";
  return e.client_id ? "client" : "internal";
}

export const fmt = (n: number) => n.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");

export const STATUS_STYLE: Record<DayStatus, string> = {
  holiday: "bg-rose-50 text-rose-400",
  off: "bg-slate-50 text-slate-300",
  future: "bg-white text-slate-300",
  ok: "bg-emerald-50 text-emerald-800",
  light: "bg-amber-100 text-amber-800",
  none: "bg-red-100 text-red-700",
};
