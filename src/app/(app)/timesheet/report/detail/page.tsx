import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { addDaysISO } from "@/lib/timesheet";
import { DEFAULT_SCHEDULE, STATUS_STYLE, dayStatus, expectedHours, fetchEntries, fmt, torontoToday } from "@/lib/timesheet-report";

export const dynamic = "force-dynamic";

const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export default async function TimesheetDetailPage({
  searchParams,
}: {
  searchParams: Promise<{ staff?: string; client?: string; category?: string; from?: string; to?: string }>;
}) {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/");

  const p = await searchParams;
  const today = torontoToday();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(p.from ?? "") ? p.from! : today;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(p.to ?? "") ? p.to! : today;

  const supabase = await createClient();
  const entries = await fetchEntries(supabase, { from, to, staffId: p.staff, clientId: p.client, categoryId: p.category });

  const [{ data: person }, { data: client }, { data: category }, { data: holidayRows }] = await Promise.all([
    p.staff
      ? supabase.from("staff").select("full_name, weekly_hours, workdays").eq("id", p.staff).maybeSingle<{ full_name: string; weekly_hours: number; workdays: number[] }>()
      : Promise.resolve({ data: null }),
    p.client && p.client !== "internal"
      ? supabase.from("clients").select("display_name").eq("id", p.client).maybeSingle<{ display_name: string }>()
      : Promise.resolve({ data: null }),
    p.category ? supabase.from("timesheet_categories").select("name").eq("id", p.category).maybeSingle<{ name: string }>() : Promise.resolve({ data: null }),
    supabase.from("stat_holidays").select("holiday_date").gte("holiday_date", from).lte("holiday_date", to).returns<{ holiday_date: string }[]>(),
  ]);
  const holidays = new Set((holidayRows ?? []).map((h) => h.holiday_date));
  const schedule = person ? { weeklyHours: Number(person.weekly_hours), workdays: person.workdays } : DEFAULT_SCHEDULE;

  const parts = [
    person?.full_name,
    p.client === "internal" ? "Internal / Admin" : client?.display_name,
    category?.name,
  ].filter(Boolean);
  const title = parts.length ? parts.join(" · ") : "All entries";
  const total = entries.reduce((t, e) => t + Number(e.hours), 0);

  // by client (with category breakdown)
  const byClient = new Map<string, { id: string; name: string; hours: number; cats: Map<string, number> }>();
  for (const e of entries) {
    const id = e.client_id ?? "internal";
    const row = byClient.get(id) ?? { id, name: e.clients?.display_name ?? "Internal / Admin", hours: 0, cats: new Map<string, number>() };
    row.hours += Number(e.hours);
    const cat = e.timesheet_categories?.name ?? "No category";
    row.cats.set(cat, (row.cats.get(cat) ?? 0) + Number(e.hours));
    byClient.set(id, row);
  }
  const clientRows = [...byClient.values()].sort((a, b) => b.hours - a.hours);

  // by staff (when looking at a client or category)
  const byStaff = new Map<string, { id: string; name: string; hours: number }>();
  for (const e of entries) {
    const row = byStaff.get(e.staff_id) ?? { id: e.staff_id, name: e.staff?.full_name ?? "Unknown", hours: 0 };
    row.hours += Number(e.hours);
    byStaff.set(e.staff_id, row);
  }
  const staffRows = [...byStaff.values()].sort((a, b) => b.hours - a.hours);

  // cleanup engagements
  const engagementHours = new Map<string, number>();
  for (const e of entries) if (e.engagement_id) engagementHours.set(e.engagement_id, (engagementHours.get(e.engagement_id) ?? 0) + Number(e.hours));
  const { data: engagements } = engagementHours.size
    ? await supabase
        .from("cleanup_engagements")
        .select("id, period_label, scope_label, clients(display_name)")
        .in("id", [...engagementHours.keys()])
        .returns<{ id: string; period_label: string; scope_label: string; clients: { display_name: string } | null }[]>()
    : { data: [] as { id: string; period_label: string; scope_label: string; clients: { display_name: string } | null }[] };

  // day strip (one person, up to two weeks)
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const strip: { date: string; hours: number }[] = [];
  if (person && span <= 14) {
    for (let d = from; d <= to; d = addDaysISO(d, 1)) {
      strip.push({ date: d, hours: entries.filter((e) => e.entry_date === d).reduce((t, e) => t + Number(e.hours), 0) });
    }
  }
  const expected = person ? expectedHours(from, to, schedule, holidays, today) : null;

  // log grouped by date, newest first
  const dates = [...new Set(entries.map((e) => e.entry_date))].sort().reverse();

  const isWeek = !!p.staff && span === 7;
  const card = "overflow-x-auto rounded-xl border border-slate-200 bg-white";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/timesheet/report" className="text-sm text-slate-500 hover:text-slate-900">
            ← Back to the report
          </Link>
          <h1 className="mt-1 text-lg font-semibold text-slate-900">{title}</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {shortDate(from)} – {shortDate(to)} · {fmt(total)} hrs
            {expected !== null && <> · expected {fmt(expected)}</>}
            {" · "}
            {entries.length} entr{entries.length === 1 ? "y" : "ies"}
          </p>
        </div>
        {isWeek && (
          <div className="flex gap-2 text-sm">
            <Link href={`/timesheet/report/detail?${new URLSearchParams({ staff: p.staff!, from: addDaysISO(from, -7), to: addDaysISO(to, -7) })}`} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-600 hover:bg-slate-50">
              ← Previous week
            </Link>
            <Link href={`/timesheet/report/detail?${new URLSearchParams({ staff: p.staff!, from: addDaysISO(from, 7), to: addDaysISO(to, 7) })}`} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-slate-600 hover:bg-slate-50">
              Next week →
            </Link>
          </div>
        )}
      </div>

      {strip.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {strip.map((d) => {
            const st = dayStatus(d.date, d.hours, schedule, holidays, today);
            return (
              <div key={d.date} className={`min-w-20 flex-1 rounded-lg px-3 py-2 text-center ${STATUS_STYLE[st]}`}>
                <div className="text-[11px] uppercase tracking-wide opacity-70">{longDate(d.date)}</div>
                <div className="mt-0.5 font-mono text-base font-semibold">{d.hours ? fmt(d.hours) : st === "holiday" ? "🎉 holiday" : st === "off" ? "off" : "—"}</div>
              </div>
            );
          })}
        </div>
      )}

      {entries.length === 0 && <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">No hours logged for this selection.</div>}

      {entries.length > 0 && (
        <>
          <div className={card}>
            <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">By client</h2>
            <table className="w-full text-sm">
              <tbody>
                {clientRows.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2 font-medium text-slate-900">{r.name}</td>
                    <td className="px-3 py-2 text-xs text-slate-500">
                      {[...r.cats.entries()].sort((a, b) => b[1] - a[1]).map(([c, h]) => `${c} ${fmt(h)}`).join(" · ")}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-semibold">{fmt(r.hours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!p.staff && staffRows.length > 0 && (
            <div className={card}>
              <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">By person</h2>
              <table className="w-full text-sm">
                <tbody>
                  {staffRows.map((r) => (
                    <tr key={r.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2 font-medium text-slate-900">
                        <Link href={`/timesheet/report/detail?${new URLSearchParams({ staff: r.id, from, to })}`} className="hover:underline">
                          {r.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2 text-right font-mono font-semibold">{fmt(r.hours)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(engagements ?? []).length > 0 && (
            <div className={card}>
              <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Cleanup engagements</h2>
              <table className="w-full text-sm">
                <tbody>
                  {(engagements ?? [])
                    .sort((a, b) => (engagementHours.get(b.id) ?? 0) - (engagementHours.get(a.id) ?? 0))
                    .map((g) => (
                      <tr key={g.id} className="border-b border-slate-100 last:border-0">
                        <td className="px-4 py-2 font-medium text-slate-900">
                          {g.clients?.display_name ?? "Client"} · {g.period_label}
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-500">{g.scope_label}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold">{fmt(engagementHours.get(g.id) ?? 0)}</td>
                        <td className="px-4 py-2 text-right">
                          <Link href={`/cleanup-ops/${g.id}`} className="text-xs text-slate-500 underline hover:text-slate-900">
                            Open →
                          </Link>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          <div className={card}>
            <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Day by day</h2>
            <div className="divide-y divide-slate-100">
              {dates.map((d) => {
                const day = entries.filter((e) => e.entry_date === d);
                const dayTotal = day.reduce((t, e) => t + Number(e.hours), 0);
                return (
                  <div key={d} className="px-4 py-3">
                    <div className="flex items-baseline justify-between">
                      <h3 className="text-sm font-semibold text-slate-700">{longDate(d)}</h3>
                      <span className="font-mono text-xs text-slate-500">{fmt(dayTotal)} h</span>
                    </div>
                    <ul className="mt-2 space-y-1.5">
                      {day.map((e) => (
                        <li key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 text-sm">
                          <div className="min-w-0">
                            <span className="font-medium text-slate-900">{e.clients?.display_name ?? "Internal / Admin"}</span>
                            <span className="text-xs text-slate-400"> · {e.timesheet_categories?.name ?? "No category"}</span>
                            {!p.staff && <span className="text-xs text-slate-400"> · {e.staff?.full_name}</span>}
                            {e.note ? <div className="text-slate-600 [overflow-wrap:anywhere]">{e.note}</div> : <div className="text-xs italic text-slate-300">No note</div>}
                          </div>
                          <span className="font-mono text-sm text-slate-700">{fmt(Number(e.hours))}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
