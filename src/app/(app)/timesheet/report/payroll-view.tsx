import { addDaysISO } from "@/lib/timesheet";
import { fmt } from "@/lib/timesheet-report";
import { dayWorked, type Payroll } from "@/lib/payroll";

const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const card = "overflow-x-auto rounded-xl border border-slate-200 bg-white";
const head = "border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400";
const num = "px-3 py-2 text-right font-mono";
const dash = (n: number) => (n ? fmt(n) : "—");

/** Daily and weekly hours per employee, for running payroll. */
export function PayrollView({ payroll }: { payroll: Payroll }) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        Whole weeks, Monday to Sunday: {shortDate(payroll.from)} – {shortDate(payroll.to)}. A vacation day shows “V”; its hours count in the Vacation column, not under the day. Stat holiday hours are each person’s worked and vacation hours in the 4 weeks before the holiday week, divided by 20, per holiday (hover a figure to see the basis). Check the last and first shift rule yourself. Export CSV gives the same figures.
      </p>

      <div className={card}>
        <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Period totals</div>
        <table className="w-full text-sm">
          <thead>
            <tr className={head}>
              <th className="px-3 py-2 font-medium">Employee</th>
              <th className="px-3 py-2 text-right font-medium">Worked</th>
              <th className="px-3 py-2 text-right font-medium">Vacation</th>
              <th className="px-3 py-2 text-right font-medium">Stat holiday</th>
              <th className="px-3 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {payroll.totals.map((t) => (
              <tr key={t.name} className="border-b border-slate-100 last:border-0">
                <td className="px-3 py-2 font-medium text-slate-900">{t.name}</td>
                <td className={num}>{dash(t.worked)}</td>
                <td className={num}>{dash(t.vacation)}</td>
                <td className={num}>{dash(t.stat)}</td>
                <td className={`${num} font-semibold`}>{dash(t.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {payroll.weeks.map((w) => (
        <div key={w.monday} className={card}>
          <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Week of {shortDate(w.monday)} – {shortDate(w.sunday)}
            {w.holidays.length > 0 && <span className="ml-2 normal-case text-rose-500">Stat holiday: {w.holidays.join(", ")}</span>}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className={head}>
                <th className="px-3 py-2 font-medium">Employee</th>
                {DAY_LABELS.map((d, i) => (
                  <th key={d} className="px-1 py-2 text-center font-medium">
                    {d} {Number(addDaysISO(w.monday, i).slice(8))}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Worked</th>
                <th className="px-3 py-2 text-right font-medium">Vacation</th>
                <th className="px-3 py-2 text-right font-medium">Stat</th>
                <th className="px-3 py-2 text-right font-medium">Total</th>
                <th className="px-3 py-2 text-center font-medium">Signed off</th>
              </tr>
            </thead>
            <tbody>
              {w.rows.map((r) => (
                <tr key={r.staffId} className="border-b border-slate-100 last:border-0">
                  <td className="px-3 py-2 font-medium text-slate-900">{r.name}</td>
                  {r.days.map((h, i) => (
                    <td key={i} className={`px-1 py-2 text-center font-mono text-xs ${r.leave[i] ? "bg-sky-50 text-sky-800" : ""}`}>
                      {r.leave[i] > 0 ? (
                        <>
                          {dayWorked(r, i) > 0 && <div>{fmt(dayWorked(r, i))}</div>}
                          <div className="font-semibold">V</div>
                        </>
                      ) : (
                        dash(h)
                      )}
                    </td>
                  ))}
                  <td className={num}>{dash(r.worked)}</td>
                  <td className={num}>{dash(r.vacation)}</td>
                  <td className={num} title={r.statBase === null ? undefined : `${fmt(r.statBase)} h in the 4 weeks before ÷ 20, per holiday`}>
                    {dash(r.stat)}
                  </td>
                  <td className={`${num} font-semibold`}>{dash(r.total)}</td>
                  <td className="px-3 py-2 text-center text-xs">{r.signedOff ? <span className="text-emerald-700">Yes</span> : <span className="text-slate-400">No</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
