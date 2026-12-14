import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { mondayOf, weekDays, addWeeks, formatWeekLabel, todayISO, payPeriodFor, addDaysISO } from "@/lib/timesheet";
import { payAnchor } from "@/lib/pay-anchor";
import type { SignoffInfo } from "./signoff-panel";
import type { Client, TimesheetCategory } from "@/lib/types";
import { TimesheetGrid } from "./timesheet-grid";

export const dynamic = "force-dynamic";

export default async function TimesheetPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; staff?: string }>;
}) {
  const { week, staff: staffParam } = await searchParams;
  const monday = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : mondayOf(new Date());
  const days = weekDays(monday);

  const access = await getStaffAccess();
  if (!access.staff) return null;

  const supabase = await createClient();

  // Admins and managers can look at anyone's timesheet (read-only here).
  // Everyone else is always pinned to their own, whatever the URL says.
  const canViewOthers = access.staff.role === "admin" || access.staff.role === "manager";
  const { data: staffList } = canViewOthers
    ? await supabase
        .from("staff")
        .select("id, full_name, active")
        .order("full_name")
        .returns<{ id: string; full_name: string; active: boolean }[]>()
    : { data: null };
  const viewed =
    canViewOthers && staffParam && staffParam !== access.staff.id
      ? (staffList ?? []).find((s) => s.id === staffParam) ?? null
      : null;
  const targetStaffId = viewed?.id ?? access.staff.id;
  const weekHref = (w: string) => `/timesheet?week=${w}${viewed ? `&staff=${viewed.id}` : ""}`;

  // Clients with timesheet-only sub-clients (e.g. Christmas Decor / NiteTime Decor) are picked by their parts.
  // If the timesheet_split_of column isn't there yet, fall back to plain active clients.
  type PickRow = Pick<Client, "id" | "display_name"> & { timesheet_split_of?: string | null };
  const split = await supabase
    .from("clients")
    .select("id, display_name, timesheet_split_of")
    .or("status.eq.active,timesheet_split_of.not.is.null")
    .order("display_name")
    .returns<PickRow[]>();
  const clients: PickRow[] = split.error
    ? ((
        await supabase.from("clients").select("id, display_name").eq("status", "active").order("display_name").returns<PickRow[]>()
      ).data ?? [])
    : (split.data ?? []);
  const splitParents = new Set(clients.map((c) => c.timesheet_split_of).filter(Boolean));
  const pickable = clients.filter((c) => !splitParents.has(c.id));

  const { data: categories } = await supabase
    .from("timesheet_categories")
    .select("id, name, active, created_at")
    .order("name")
    .returns<TimesheetCategory[]>();

  const { data: entries } = await supabase
    .from("time_entries")
    .select("id, client_id, category_id, engagement_id, entry_date, hours, note")
    .eq("staff_id", targetStaffId)
    .gte("entry_date", days[0].date)
    .lte("entry_date", days[6].date);

  const engagementIds = [...new Set((entries ?? []).map((e) => e.engagement_id).filter(Boolean))] as string[];
  const { data: engagements } = engagementIds.length
    ? await supabase
        .from("cleanup_engagements")
        .select("id, period_label, scope_label")
        .in("id", engagementIds)
        .returns<{ id: string; period_label: string; scope_label: string }[]>()
    : { data: [] as { id: string; period_label: string; scope_label: string }[] };
  const engagementLabels = Object.fromEntries(
    (engagements ?? []).map((g) => [g.id, [g.period_label, g.scope_label].filter(Boolean).join(" · ")]),
  );

  const { data: locks } = await supabase
    .from("timesheet_locks")
    .select("period_start, period_end")
    .lte("period_start", days[6].date)
    .gte("period_end", days[0].date)
    .returns<{ period_start: string; period_end: string }[]>();

  const { data: holidayRows } = await supabase
    .from("stat_holidays")
    .select("holiday_date, name")
    .gte("holiday_date", days[0].date)
    .lte("holiday_date", days[6].date)
    .returns<{ holiday_date: string; name: string }[]>();
  const holidays = Object.fromEntries((holidayRows ?? []).map((h) => [h.holiday_date, h.name]));

  // Biweekly sign-off for the pay period containing the middle of this week.
  const period = payPeriodFor(days[3].date, await payAnchor(supabase));
  const [{ data: periodEntries }, { data: signoff }] = await Promise.all([
    supabase
      .from("time_entries")
      .select("hours")
      .eq("staff_id", targetStaffId)
      .gte("entry_date", period.start)
      .lte("entry_date", period.end),
    supabase
      .from("timesheet_signoffs")
      .select("signed_at, total_hours")
      .eq("staff_id", targetStaffId)
      .eq("period_start", period.start)
      .maybeSingle<{ signed_at: string; total_hours: number }>(),
  ]);
  const signoffInfo: SignoffInfo = {
    start: period.start,
    end: period.end,
    totalHours: (periodEntries ?? []).reduce((t, e) => t + Number(e.hours), 0),
    signedAt: signoff?.signed_at ?? null,
    signedHours: signoff ? Number(signoff.total_hours) : null,
    canSign: todayISO() >= addDaysISO(period.end, -3),
  };

  return (
    <TimesheetGrid
      key={`${monday}-${targetStaffId}`}
      holidays={holidays}
      signoff={signoffInfo}
      engagementLabels={engagementLabels}
      locks={(locks ?? []).map((l) => ({ start: l.period_start, end: l.period_end }))}
      monday={monday}
      prevWeekHref={weekHref(addWeeks(monday, -1))}
      nextWeekHref={weekHref(addWeeks(monday, 1))}
      weekLabel={formatWeekLabel(monday)}
      days={days}
      viewingName={viewed?.full_name ?? null}
      editingStaffId={viewed && access.staff.role === "admin" ? viewed.id : null}
      staffOptions={
        canViewOthers
          ? (staffList ?? [])
              .filter((s) => s.id !== access.staff!.id)
              .map((s) => ({ id: s.id, name: s.full_name, active: s.active }))
          : null
      }
      selectedStaffId={viewed?.id ?? ""}
      clients={pickable.map((c) => ({ id: c.id, name: c.display_name }))}
      categories={(categories ?? []).map((c) => ({ id: c.id, name: c.name, active: c.active }))}
      entries={entries ?? []}
      todayIso={todayISO()}
      canSeeReport={access.staff.role === "admin"}
    />
  );
}
