import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { SettingsNav } from "../settings-nav";
import { ScheduleRow } from "./schedule-row";

export const dynamic = "force-dynamic";

export default async function WorkSchedulesPage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/");

  const supabase = await createClient();
  const { data } = await supabase
    .from("staff")
    .select("id, full_name, weekly_hours, workdays")
    .eq("active", true)
    .order("full_name")
    .returns<{ id: string; full_name: string; weekly_hours: number; workdays: number[] }[]>();

  return (
    <div>
      <SettingsNav active="/settings/work-schedules" />
      <h1 className="text-lg font-semibold text-slate-900">Work schedules</h1>
      <p className="mt-1 max-w-2xl text-sm text-slate-500">
        How many hours each person is expected to work, and on which days. The timesheet report uses this to flag days with no hours or fewer than expected, and
        to compare each week against the target. Stat holidays are left out automatically.
      </p>
      <ul className="mt-6 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
        {(data ?? [])
          .filter((s) => !/\(test\)/i.test(s.full_name))
          .map((s) => (
            <ScheduleRow key={s.id} staffId={s.id} name={s.full_name} weeklyHours={Number(s.weekly_hours)} workdays={s.workdays} />
          ))}
      </ul>
    </div>
  );
}
