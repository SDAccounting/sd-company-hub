import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { SettingsNav } from "../settings-nav";
import { LockForm, LockNextForm } from "./lock-form";
import { UnlockButton } from "./unlock-button";
import { ReopenButton } from "./reopen-button";
import { mondayOf, todayISO } from "@/lib/timesheet";

export const dynamic = "force-dynamic";

interface LockRow {
  id: string;
  period_start: string;
  period_end: string;
  note: string | null;
  locked_at: string;
  staff: { full_name: string } | null;
}

function addDays(iso: string, days: number) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default async function TimesheetLocksPage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") {
    redirect("/");
  }

  const supabase = await createClient();
  const { data: locks } = await supabase
    .from("timesheet_locks")
    .select("id, period_start, period_end, note, locked_at, staff:locked_by(full_name)")
    .order("period_start", { ascending: false })
    .returns<LockRow[]>();

  const latestEnd = (locks ?? []).reduce((max, l) => (l.period_end > max ? l.period_end : max), "");
  const suggestedStart = latestEnd ? addDays(latestEnd, 1) : "";

  // Who has signed off on the current pay period (and the one before it).
  const thisMonday = mondayOf(new Date(`${todayISO()}T00:00:00Z`));
  const current = { start: addDays(thisMonday, -7), end: addDays(thisMonday, -1) }; // last week: the one to sign now
  const periods = [current, { start: addDays(thisMonday, -14), end: addDays(thisMonday, -8) }];
  const [{ data: staffList }, { data: signoffs }] = await Promise.all([
    supabase.from("staff").select("id, full_name").eq("active", true).order("full_name").returns<{ id: string; full_name: string }[]>(),
    supabase
      .from("timesheet_signoffs")
      .select("id, staff_id, period_start, period_end, total_hours, signed_at")
      .lte("period_start", periods[0].end)
      .gte("period_end", periods[1].start)
      .returns<{ id: string; staff_id: string; period_start: string; period_end: string; total_hours: number; signed_at: string }[]>(),
  ]);

  return (
    <div>
      <SettingsNav active="/settings/timesheet-locks" />
      <h1 className="text-lg font-semibold text-slate-900">Timesheet locks</h1>
      <p className="mt-1 text-sm text-slate-500">
        Lock a pay period once it&apos;s been processed. Nobody — staff or admins — can add, change or delete hours
        dated inside a locked period until you unlock it here.
      </p>

      <div className="mt-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Staff sign-offs</h2>
        {periods.map((p) => (
          <div key={p.start} className="rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
              {p.start} → {p.end}
              {p.start === current.start && " (last week, to sign now)"}
            </div>
            <ul className="divide-y divide-slate-100">
              {(staffList ?? []).map((s) => {
                const so = (signoffs ?? []).find((x) => x.staff_id === s.id && x.period_start <= p.start && x.period_end >= p.end);
                return (
                  <li key={s.id} className="flex items-center justify-between px-4 py-2 text-sm">
                    <span className="text-slate-900">{s.full_name}</span>
                    {so ? (
                      <span className="flex items-center gap-3 text-xs text-emerald-700">
                        ✓ Signed {new Date(so.signed_at).toLocaleDateString("en-CA")} · {Number(so.total_hours).toFixed(2)} h
                        <ReopenButton signoffId={so.id} name={s.full_name} />
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Not signed yet</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        <h2 className="pt-2 text-sm font-semibold text-slate-900">Pay period locks</h2>
      </div>

      <div className="mt-2 rounded-lg border border-slate-200 bg-white">
        <ul className="divide-y divide-slate-100">
          {locks?.map((l) => (
            <li key={l.id} className="flex items-center justify-between px-4 py-3">
              <div>
                <div className="text-sm font-medium text-slate-900">
                  🔒 {l.period_start} → {l.period_end}
                </div>
                <div className="text-xs text-slate-400">
                  Locked {new Date(l.locked_at).toLocaleDateString("en-CA")}
                  {l.staff?.full_name && ` by ${l.staff.full_name}`}
                  {l.note && ` · ${l.note}`}
                </div>
              </div>
              <UnlockButton id={l.id} label={`${l.period_start} → ${l.period_end}`} />
            </li>
          ))}
          {(!locks || locks.length === 0) && (
            <li className="px-4 py-6 text-sm text-slate-500">No periods locked yet.</li>
          )}
        </ul>
        {suggestedStart && <LockNextForm start={suggestedStart} end={addDays(suggestedStart, 13)} />}
        <LockForm suggestedStart={suggestedStart} />
      </div>
    </div>
  );
}
