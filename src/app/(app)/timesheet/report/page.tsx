import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { addDaysISO, payPeriodFor } from "@/lib/timesheet";
import { payAnchor } from "@/lib/pay-anchor";
import { loadPayroll } from "@/lib/payroll";
import { PayrollView } from "./payroll-view";
import {
  DEFAULT_SCHEDULE,
  STATUS_STYLE,
  bucketOf,
  dayStatus,
  expectedHours,
  fetchEntries,
  fmt,
  mondayOfISO,
  torontoToday,
  type Schedule,
} from "@/lib/timesheet-report";
import { ClearSampleButton } from "./clear-sample-button";

export const dynamic = "force-dynamic";

type View = "staff" | "client" | "category" | "billable" | "trend" | "payroll";

const VIEWS: { key: View; label: string }[] = [
  { key: "staff", label: "Staff by week" },
  { key: "payroll", label: "Payroll" },
  { key: "client", label: "By client" },
  { key: "category", label: "By category" },
  { key: "billable", label: "Billable vs internal" },
  { key: "trend", label: "8-week trend" },
];

const RANGES = [
  { key: "thisweek", label: "This week" },
  { key: "lastweek", label: "Last week" },
  { key: "payperiod", label: "This pay period" },
  { key: "lastpayperiod", label: "Last pay period" },
  { key: "last4", label: "Last 4 weeks" },
  { key: "thismonth", label: "This month" },
  { key: "lastmonth", label: "Last month" },
  { key: "custom", label: "Custom" },
];

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;
const monthEnd = (iso: string) => {
  const [y, m] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });

interface StaffRow {
  id: string;
  full_name: string;
  weekly_hours: number;
  workdays: number[];
}

export default async function TimesheetReportPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string; from?: string; to?: string; view?: string }>;
}) {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/");

  const params = await searchParams;
  const view: View = VIEWS.some((v) => v.key === params.view) ? (params.view as View) : "staff";
  const range = RANGES.some((r) => r.key === params.range) ? params.range! : view === "payroll" ? "payperiod" : "thisweek";
  const today = torontoToday();
  const thisMonday = mondayOfISO(today);
  const supabase = await createClient();
  const period = payPeriodFor(today, await payAnchor(supabase));

  let from: string;
  let to: string;
  switch (range) {
    case "lastweek":
      from = addDaysISO(thisMonday, -7);
      to = addDaysISO(thisMonday, -1);
      break;
    case "payperiod":
      from = period.start;
      to = period.end;
      break;
    case "lastpayperiod":
      from = addDaysISO(period.start, -14);
      to = addDaysISO(period.start, -1);
      break;
    case "last4":
      from = addDaysISO(thisMonday, -21);
      to = addDaysISO(thisMonday, 6);
      break;
    case "thismonth":
      from = monthStart(today);
      to = monthEnd(today);
      break;
    case "lastmonth": {
      const lm = addDaysISO(monthStart(today), -1);
      from = monthStart(lm);
      to = monthEnd(lm);
      break;
    }
    case "custom":
      from = /^\d{4}-\d{2}-\d{2}$/.test(params.from ?? "") ? params.from! : thisMonday;
      to = /^\d{4}-\d{2}-\d{2}$/.test(params.to ?? "") ? params.to! : addDaysISO(thisMonday, 6);
      if (to < from) [from, to] = [to, from];
      break;
    default:
      from = thisMonday;
      to = addDaysISO(thisMonday, 6);
  }

  // Weeks are shown whole, so fetch from the Monday on or before `from` to the Sunday on or after `to`.
  const fetchFrom = view === "trend" ? addDaysISO(thisMonday, -49) : mondayOfISO(from);
  const fetchTo = view === "trend" ? addDaysISO(thisMonday, 6) : addDaysISO(mondayOfISO(to), 6);

  const [entries, { data: staffRows }, { data: holidayRows }] = await Promise.all([
    fetchEntries(supabase, { from: fetchFrom, to: fetchTo }),
    supabase
      .from("staff")
      .select("id, full_name, weekly_hours, workdays")
      .eq("active", true)
      .order("full_name")
      .returns<StaffRow[]>(),
    supabase.from("stat_holidays").select("holiday_date").gte("holiday_date", fetchFrom).lte("holiday_date", fetchTo).returns<{ holiday_date: string }[]>(),
  ]);

  const holidays = new Set((holidayRows ?? []).map((h) => h.holiday_date));
  const staff = (staffRows ?? []).filter((s) => !/\(test\)/i.test(s.full_name));
  const scheduleOf = (id: string): Schedule => {
    const s = staff.find((x) => x.id === id);
    return s ? { weeklyHours: Number(s.weekly_hours), workdays: s.workdays } : DEFAULT_SCHEDULE;
  };

  // The shown period's entries (client/category/billable views use the exact range).
  const inRange = entries.filter((e) => e.entry_date >= from && e.entry_date <= to);
  const sampleCount = entries.filter((e) => e.is_sample).length;
  const total = inRange.reduce((t, e) => t + Number(e.hours), 0);

  const qs = (over: Record<string, string>) => {
    const p = new URLSearchParams({ view, range, ...(range === "custom" ? { from, to } : {}), ...over });
    return `/timesheet/report?${p}`;
  };
  const detail = (o: Record<string, string>) => `/timesheet/report/detail?${new URLSearchParams({ from, to, ...o })}`;

  const tab = (active: boolean) =>
    `border-b-2 px-3 py-2 text-sm font-medium transition ${active ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-700"}`;
  const card = "overflow-x-auto rounded-xl border border-slate-200 bg-white";
  const th = "px-3 py-2 font-medium";

  // ------------------------------ views ------------------------------
  let body: React.ReactNode = null;

  if (view === "staff") {
    const weeks: string[] = [];
    for (let m = mondayOfISO(from); m <= to; m = addDaysISO(m, 7)) weeks.push(m);
    weeks.reverse(); // newest first

    const grid = new Map<string, number[]>(); // `${staffId}|${monday}` -> 7 days
    for (const e of entries) {
      const mon = mondayOfISO(e.entry_date);
      const key = `${e.staff_id}|${mon}`;
      const days = grid.get(key) ?? [0, 0, 0, 0, 0, 0, 0];
      const idx = Math.round((Date.parse(e.entry_date) - Date.parse(mon)) / 86400000);
      days[idx] += Number(e.hours);
      grid.set(key, days);
    }

    body = (
      <div className={card}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className={th}>Staff</th>
              {DAY_LABELS.map((d) => (
                <th key={d} className="px-1 py-2 text-center font-medium">
                  {d}
                </th>
              ))}
              <th className={`${th} text-right`}>Hours</th>
              <th className={`${th} text-right`}>Expected</th>
              <th className={`${th} text-right`}>±</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {weeks.map((mon) => (
              <WeekBlock key={mon} mon={mon} staff={staff} grid={grid} holidays={holidays} today={today} scheduleOf={scheduleOf} detailHref={(id) => detail({ staff: id, from: mon, to: addDaysISO(mon, 6) })} />
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (view === "payroll") body = <PayrollView payroll={await loadPayroll(supabase, from, to)} />;

  if (view === "client") {
    const map = new Map<string, { id: string; name: string; hours: number; people: Set<string> }>();
    for (const e of inRange) {
      const id = e.client_id ?? "internal";
      const row = map.get(id) ?? { id, name: e.clients?.display_name ?? "Internal / Admin", hours: 0, people: new Set<string>() };
      row.hours += Number(e.hours);
      row.people.add(e.staff_id);
      map.set(id, row);
    }
    const rows = [...map.values()].sort((a, b) => b.hours - a.hours);
    body = (
      <div className={card}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className={th}>Client</th>
              <th className={`${th} text-right`}>Hours</th>
              <th className={`${th} text-right`}>People</th>
              <th className={th}>Share</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-slate-100 last:border-0">
                <td className="px-3 py-2 font-medium text-slate-900">{r.name}</td>
                <td className="px-3 py-2 text-right font-mono">{fmt(r.hours)}</td>
                <td className="px-3 py-2 text-right font-mono">{r.people.size}</td>
                <td className="w-48 px-3 py-2">
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-blue-500" style={{ width: `${(r.hours / (rows[0]?.hours || 1)) * 100}%` }} />
                  </div>
                </td>
                <td className="px-3 py-2 text-right">
                  <Link href={detail({ client: r.id })} className="text-xs text-slate-500 underline hover:text-slate-900">
                    Who and when →
                  </Link>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <EmptyRow cols={5} />}
          </tbody>
        </table>
      </div>
    );
  }

  if (view === "category") {
    const map = new Map<string, { id: string; name: string; hours: number }>();
    for (const e of inRange) {
      const id = e.category_id ?? "none";
      const row = map.get(id) ?? { id, name: e.timesheet_categories?.name ?? "No category", hours: 0 };
      row.hours += Number(e.hours);
      map.set(id, row);
    }
    const rows = [...map.values()].sort((a, b) => b.hours - a.hours);
    body = (
      <div className={card}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className={th}>Category</th>
              <th className={`${th} text-right`}>Hours</th>
              <th className={`${th} text-right`}>% of total</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-slate-100 last:border-0">
                <td className="px-3 py-2 font-medium text-slate-900">{r.name}</td>
                <td className="px-3 py-2 text-right font-mono">{fmt(r.hours)}</td>
                <td className="px-3 py-2 text-right font-mono text-slate-500">{total ? Math.round((r.hours / total) * 100) : 0}%</td>
                <td className="px-3 py-2 text-right">
                  {r.id !== "none" && (
                    <Link href={detail({ category: r.id })} className="text-xs text-slate-500 underline hover:text-slate-900">
                      Who and when →
                    </Link>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <EmptyRow cols={4} />}
          </tbody>
        </table>
      </div>
    );
  }

  if (view === "billable") {
    const sums = { client: 0, internal: 0, timeoff: 0 };
    const perStaff = new Map<string, { name: string; client: number; internal: number; timeoff: number }>();
    for (const e of inRange) {
      const b = bucketOf(e);
      sums[b] += Number(e.hours);
      const row = perStaff.get(e.staff_id) ?? { name: e.staff?.full_name ?? "Unknown", client: 0, internal: 0, timeoff: 0 };
      row[b] += Number(e.hours);
      perStaff.set(e.staff_id, row);
    }
    const worked = sums.client + sums.internal;
    const pct = (n: number) => (worked ? Math.round((n / worked) * 100) : 0);
    body = (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            ["Client work", sums.client, `${pct(sums.client)}% of worked hours`],
            ["Internal / admin", sums.internal, `${pct(sums.internal)}% of worked hours`],
            ["Time off", sums.timeoff, "not counted as worked"],
          ].map(([label, hours, note]) => (
            <div key={label as string} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
              <div className="mt-1 text-xl font-semibold text-slate-900">{fmt(hours as number)}</div>
              <div className="mt-1 text-xs text-slate-400">{note}</div>
            </div>
          ))}
        </div>
        <div className={card}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
                <th className={th}>Staff</th>
                <th className={`${th} text-right`}>Client</th>
                <th className={`${th} text-right`}>Internal</th>
                <th className={`${th} text-right`}>Time off</th>
                <th className={`${th} text-right`}>Client share</th>
              </tr>
            </thead>
            <tbody>
              {[...perStaff.entries()]
                .sort((a, b) => a[1].name.localeCompare(b[1].name))
                .map(([id, r]) => (
                  <tr key={id} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-2 font-medium text-slate-900">
                      <Link href={detail({ staff: id })} className="hover:underline">
                        {r.name}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{fmt(r.client)}</td>
                    <td className="px-3 py-2 text-right font-mono">{fmt(r.internal)}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-400">{fmt(r.timeoff)}</td>
                    <td className="px-3 py-2 text-right font-mono">{r.client + r.internal ? Math.round((r.client / (r.client + r.internal)) * 100) : 0}%</td>
                  </tr>
                ))}
              {perStaff.size === 0 && <EmptyRow cols={5} />}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (view === "trend") {
    const weeks: string[] = [];
    for (let i = 7; i >= 0; i--) weeks.push(addDaysISO(thisMonday, -7 * i));
    const sums = new Map<string, number>();
    for (const e of entries) sums.set(`${e.staff_id}|${mondayOfISO(e.entry_date)}`, (sums.get(`${e.staff_id}|${mondayOfISO(e.entry_date)}`) ?? 0) + Number(e.hours));
    body = (
      <div className={card}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className={th}>Staff</th>
              {weeks.map((w) => (
                <th key={w} className="px-2 py-2 text-center font-medium">
                  {shortDate(w)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {staff.map((s) => {
              const sch = scheduleOf(s.id);
              return (
                <tr key={s.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-3 py-2 font-medium text-slate-900">{s.full_name}</td>
                  {weeks.map((w) => {
                    const h = sums.get(`${s.id}|${w}`) ?? 0;
                    const exp = expectedHours(w, addDaysISO(w, 6), sch, holidays, w === thisMonday ? today : undefined);
                    const ratio = exp > 0 ? h / exp : 1;
                    const style = exp === 0 ? "bg-slate-50 text-slate-400" : ratio >= 0.95 ? "bg-emerald-50 text-emerald-800" : ratio >= 0.75 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-700";
                    return (
                      <td key={w} className="px-1.5 py-1.5 text-center">
                        <Link href={detail({ staff: s.id, from: w, to: addDaysISO(w, 6) })} className={`block rounded-md px-1 py-1 font-mono text-xs ${style}`}>
                          {h ? fmt(h) : "—"}
                        </Link>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-400">Green: at least 95% of expected hours. Amber: 75–95%. Red: under 75%. Weeks are Monday to Sunday; the current week is measured to today.</p>
      </div>
    );
  }

  const exportQuery = new URLSearchParams({ from, to, ...(view === "payroll" ? { view } : {}) }).toString();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Timesheet report</h1>
          <p className="mt-1 text-sm text-slate-500">
            {view === "trend" ? "Last 8 weeks" : `${shortDate(from)} – ${shortDate(to)}`} · {fmt(view === "trend" ? entries.reduce((t, e) => t + Number(e.hours), 0) : total)} hrs
          </p>
        </div>
        <div className="flex items-center gap-3">
          <ClearSampleButton sampleCount={sampleCount} />
          {view === "payroll" && (
            <a href={`/timesheet/report/export?${exportQuery}&summary=1`} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700">
              Export pay summary
            </a>
          )}
          <a href={`/timesheet/report/export?${exportQuery}`} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
            Export CSV
          </a>
          <Link href="/timesheet" className="text-sm text-slate-500 hover:text-slate-700">
            ← Back to timesheet
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {VIEWS.map((v) => (
          <Link key={v.key} href={v.key === "payroll" ? "/timesheet/report?view=payroll" : qs({ view: v.key })} className={tab(v.key === view)}>
            {v.label}
          </Link>
        ))}
      </div>

      {view !== "trend" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {RANGES.filter((r) => r.key !== "custom").map((r) => (
            <Link
              key={r.key}
              href={`/timesheet/report?${new URLSearchParams({ view, range: r.key })}`}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${range === r.key ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
            >
              {r.label}
            </Link>
          ))}
          <form className="ml-2 flex items-center gap-2">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="range" value="custom" />
            <input type="date" name="from" defaultValue={from} className="rounded-md border border-slate-300 px-2 py-1 text-xs" />
            <span className="text-xs text-slate-400">to</span>
            <input type="date" name="to" defaultValue={to} className="rounded-md border border-slate-300 px-2 py-1 text-xs" />
            <button className={`rounded-full border px-3 py-1 text-xs font-medium ${range === "custom" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>Custom range</button>
          </form>
        </div>
      )}

      {body}
    </div>
  );
}

function EmptyRow({ cols }: { cols: number }) {
  return (
    <tr>
      <td colSpan={cols} className="px-4 py-8 text-center text-slate-400">
        No hours logged in this period.
      </td>
    </tr>
  );
}

function WeekBlock({
  mon,
  staff,
  grid,
  holidays,
  today,
  scheduleOf,
  detailHref,
}: {
  mon: string;
  staff: { id: string; full_name: string }[];
  grid: Map<string, number[]>;
  holidays: Set<string>;
  today: string;
  scheduleOf: (id: string) => Schedule;
  detailHref: (staffId: string) => string;
}) {
  const sun = addDaysISO(mon, 6);
  return (
    <>
      <tr className="bg-slate-50">
        <td colSpan={12} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Week of {shortDate(mon)} – {shortDate(sun)}
        </td>
      </tr>
      {staff.map((s) => {
        const days = grid.get(`${s.id}|${mon}`) ?? [0, 0, 0, 0, 0, 0, 0];
        const sch = scheduleOf(s.id);
        const hours = days.reduce((a, b) => a + b, 0);
        const exp = expectedHours(mon, sun, sch, holidays, today);
        const diff = hours - exp;
        return (
          <tr key={s.id} className="border-b border-slate-100 last:border-0">
            <td className="px-3 py-2 font-medium text-slate-900">{s.full_name}</td>
            {days.map((h, i) => {
              const date = addDaysISO(mon, i);
              const st = dayStatus(date, h, sch, holidays, today);
              return (
                <td key={i} className="px-0.5 py-1">
                  <div
                    title={st === "holiday" ? "Statutory holiday" : st === "none" ? "No hours logged" : st === "light" ? "Lighter than expected" : undefined}
                    className={`rounded px-1 py-1 text-center font-mono text-xs ${STATUS_STYLE[st]}`}
                  >
                    {h ? fmt(h) : st === "holiday" ? "🎉" : "·"}
                  </div>
                </td>
              );
            })}
            <td className="px-3 py-2 text-right font-mono font-semibold">{fmt(hours)}</td>
            <td className="px-3 py-2 text-right font-mono text-slate-500">{fmt(exp)}</td>
            <td className={`px-3 py-2 text-right font-mono ${diff < -0.01 ? "text-red-600" : "text-slate-400"}`}>{Math.abs(diff) < 0.01 ? "—" : `${diff > 0 ? "+" : ""}${fmt(diff)}`}</td>
            <td className="px-3 py-2 text-right">
              <Link href={detailHref(s.id)} className="text-xs text-slate-500 underline hover:text-slate-900">
                What they worked on →
              </Link>
            </td>
          </tr>
        );
      })}
    </>
  );
}

