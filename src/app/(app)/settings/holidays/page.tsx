import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { SettingsNav } from "../settings-nav";
import { AddHolidayForm, DeleteHolidayButton } from "./holiday-forms";

export const dynamic = "force-dynamic";

export default async function HolidaysPage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/");

  const supabase = await createClient();
  const { data: holidays } = await supabase
    .from("stat_holidays")
    .select("holiday_date, name")
    .order("holiday_date")
    .returns<{ holiday_date: string; name: string }[]>();

  const today = new Date().toISOString().slice(0, 10);
  const upcoming = (holidays ?? []).filter((h) => h.holiday_date >= today);
  const past = (holidays ?? []).filter((h) => h.holiday_date < today);
  const weekday = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { weekday: "short", timeZone: "UTC" });

  const list = (rows: { holiday_date: string; name: string }[], empty: string) => (
    <ul className="divide-y divide-slate-100">
      {rows.map((h) => (
        <li key={h.holiday_date} className="flex items-center justify-between px-4 py-2.5">
          <div className="text-sm text-slate-900">
            <span className="font-mono text-xs text-slate-500">
              {h.holiday_date} · {weekday(h.holiday_date)}
            </span>{" "}
            {h.name}
          </div>
          <DeleteHolidayButton date={h.holiday_date} name={h.name} />
        </li>
      ))}
      {rows.length === 0 && <li className="px-4 py-4 text-sm text-slate-400">{empty}</li>}
    </ul>
  );

  return (
    <div>
      <SettingsNav active="/settings/holidays" />
      <h1 className="text-lg font-semibold text-slate-900">Stat holidays</h1>
      <p className="mt-1 max-w-2xl text-sm text-slate-500">
        These days are blocked on everyone&apos;s timesheet: hours can&apos;t be logged on them, and they&apos;re marked on the
        calendar. Ontario holidays are loaded through 2028. Add or remove any day here, for example the Civic Holiday if the
        firm closes for it.
      </p>

      <div className="mt-6 rounded-lg border border-slate-200 bg-white">
        <h2 className="border-b border-slate-100 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-400">Upcoming</h2>
        {list(upcoming, "No upcoming holidays on file.")}
        <AddHolidayForm />
      </div>

      {past.length > 0 && (
        <details className="mt-4 rounded-lg border border-slate-200 bg-white">
          <summary className="cursor-pointer px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Past ({past.length})
          </summary>
          {list(past, "")}
        </details>
      )}
    </div>
  );
}
