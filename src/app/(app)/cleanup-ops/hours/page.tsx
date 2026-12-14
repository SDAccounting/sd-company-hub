import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { CleanupNav } from "../cleanup-nav";
import { HoursEntryForm } from "./hours-entry-form";
import { DeleteEntryButton } from "../[id]/delete-entry-button";
import { EditNote } from "../[id]/edit-note";

export const dynamic = "force-dynamic";

interface EntryRow {
  id: string;
  engagement_id: string;
  staff_id: string;
  entry_date: string;
  hours: number;
  note: string | null;
  staff: { full_name: string } | null;
}

interface EngagementRow {
  id: string;
  client_id: string;
  period_label: string;
  clients: { display_name: string } | null;
}

interface YearHours {
  engagement_id: string;
  total_hours: number;
  staff_count: number;
  first_worked_on: string | null;
  last_worked_on: string | null;
}

const fmt = (n: number) => n.toFixed(2).replace(/\.00$/, "");

export default async function CleanupHoursPage({
  searchParams,
}: {
  searchParams: Promise<{ staff?: string; client?: string }>;
}) {
  const access = await getStaffAccess();
  if (!access.staff || !canAccess(access, "cleanup_ops")) redirect("/");
  const isAdmin = access.staff.role === "admin";
  const { staff: staffFilter = "", client: clientFilter = "" } = await searchParams;

  const supabase = await createClient();

  let isEarner = false;
  if (!isAdmin) {
    const { data: sf } = await createAdminClient()
      .from("cleanup_staff_finance")
      .select("earns_commission")
      .eq("staff_id", access.staff.id)
      .maybeSingle<{ earns_commission: boolean }>();
    isEarner = !!sf?.earns_commission;
  }

  const [{ data: entries }, { data: engagements }, { data: yearHours }, { data: category }, { data: staffList }] =
    await Promise.all([
      supabase
        .from("time_entries")
        .select("id, engagement_id, staff_id, entry_date, hours, note, staff(full_name)")
        .not("engagement_id", "is", null)
        .gt("hours", 0)
        .order("entry_date", { ascending: false })
        .limit(500)
        .returns<EntryRow[]>(),
      supabase
        .from("cleanup_engagements")
        .select("id, client_id, period_label, clients(display_name)")
        .order("sort_order")
        .returns<EngagementRow[]>(),
      supabase.from("cleanup_engagement_hours").select("*").returns<YearHours[]>(),
      supabase.from("timesheet_categories").select("id, name").in("name", ["Cleanup", "Admin"]).returns<{ id: string; name: string }[]>(),
      supabase.from("staff").select("id, full_name").order("full_name").returns<{ id: string; full_name: string }[]>(),
    ]);

  const engById = new Map((engagements ?? []).map((e) => [e.id, e]));
  const label = (id: string) => {
    const e = engById.get(id);
    return e ? `${e.clients?.display_name ?? "Client"} · ${e.period_label}` : "Unknown engagement";
  };

  const clients = [
    ...new Map(
      (engagements ?? []).map((e) => [e.client_id, e.clients?.display_name ?? "Client"] as [string, string]),
    ).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1]));

  const filtered = (entries ?? []).filter((e) => {
    if (staffFilter && e.staff_id !== staffFilter) return false;
    if (clientFilter && engById.get(e.engagement_id)?.client_id !== clientFilter) return false;
    return true;
  });

  const totalInView = filtered.reduce((t, e) => t + Number(e.hours), 0);
  const thisMonthKey = new Date().toISOString().slice(0, 7);
  const thisMonth = (entries ?? [])
    .filter((e) => e.entry_date.slice(0, 7) === thisMonthKey)
    .reduce((t, e) => t + Number(e.hours), 0);

  const byYear = (yearHours ?? [])
    .map((h) => ({ ...h, total: Number(h.total_hours) }))
    .filter((h) => h.total > 0 && engById.has(h.engagement_id))
    .filter((h) => !clientFilter || engById.get(h.engagement_id)?.client_id === clientFilter)
    .sort((a, b) => b.total - a.total);
  const maxYear = Math.max(1, ...byYear.map((h) => h.total));

  const byPerson = new Map<string, { name: string; hours: number }>();
  for (const e of filtered) {
    const row = byPerson.get(e.staff_id) ?? { name: e.staff?.full_name ?? "—", hours: 0 };
    row.hours += Number(e.hours);
    byPerson.set(e.staff_id, row);
  }

  const card = "rounded-xl border border-slate-200 bg-white p-4";

  return (
    <div className="space-y-5">
      <div>
        <CleanupNav active="/cleanup-ops/hours" isAdmin={isAdmin} isEarner={isEarner} />
        <h1 className="text-lg font-semibold text-slate-900">{isAdmin ? "Hours" : "My hours"}</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Every entry belongs to one client year, which is what makes the pricing question answerable. These are the same
          hours as your timesheet: log them here or there and they show up in both.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Hours in view</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{fmt(totalInView)}</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">This month</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{fmt(thisMonth)}</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Entries</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{filtered.length}</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Years with time</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{byYear.length}</div>
        </div>
      </div>

      <HoursEntryForm
        categoryId={category?.find((c) => c.name === "Cleanup")?.id ?? null}
        adminCategoryId={category?.find((c) => c.name === "Admin")?.id ?? null}
        engagements={(engagements ?? [])
          .map((e) => ({ id: e.id, clientId: e.client_id, label: `${e.clients?.display_name ?? "Client"} · ${e.period_label}` }))}
      />

      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        {isAdmin && (
          <div>
            <label className="block text-xs text-slate-500">Staff</label>
            <select name="staff" defaultValue={staffFilter} className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">All staff</option>
              {(staffList ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="block text-xs text-slate-500">Client</label>
          <select name="client" defaultValue={clientFilter} className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm">
            <option value="">All clients</option>
            {clients.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800">
          Filter
        </button>
        {(staffFilter || clientFilter) && (
          <Link href="/cleanup-ops/hours" className="text-sm text-slate-500 hover:text-slate-900">
            Clear
          </Link>
        )}
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Hours by cleanup year</h2>
          <p className="text-xs text-slate-400">{isAdmin ? "Margins live on the Pricing tab" : "Your assigned years"}</p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-2 font-medium">Client</th>
              <th className="px-3 py-2 font-medium">Year</th>
              <th className="px-3 py-2 text-right font-medium">Hours</th>
              <th className="w-56 px-3 py-2 font-medium">Share</th>
              <th className="px-3 py-2 text-right font-medium">People</th>
              <th className="px-3 py-2 font-medium">First</th>
              <th className="px-3 py-2 font-medium">Last</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {byYear.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                  No hours logged yet.
                </td>
              </tr>
            )}
            {byYear.map((h) => {
              const e = engById.get(h.engagement_id)!;
              return (
                <tr key={h.engagement_id}>
                  <td className="px-4 py-2 font-medium text-slate-900">{e.clients?.display_name}</td>
                  <td className="px-3 py-2 font-mono text-xs">{e.period_label}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">{fmt(h.total)}</td>
                  <td className="px-3 py-2">
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-blue-500" style={{ width: `${(h.total / maxYear) * 100}%` }} />
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{h.staff_count}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{h.first_worked_on}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{h.last_worked_on}</td>
                  <td className="px-3 py-2 text-right">
                    <Link href={`/cleanup-ops/${h.engagement_id}`} className="text-xs text-slate-500 underline hover:text-slate-900">
                      Open
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Entries</h2>
          <div className="max-h-[520px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Engagement</th>
                  {isAdmin && <th className="px-3 py-2 font-medium">Who</th>}
                  <th className="px-3 py-2 text-right font-medium">Hours</th>
                  <th className="px-3 py-2 font-medium">Note</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                      Nothing logged yet.
                    </td>
                  </tr>
                )}
                {filtered.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-xs">{e.entry_date}</td>
                    <td className="px-3 py-2 text-xs">{label(e.engagement_id)}</td>
                    {isAdmin && <td className="px-3 py-2 text-xs">{e.staff?.full_name ?? "—"}</td>}
                    <td className="px-3 py-2 text-right font-mono">{Number(e.hours).toFixed(2)}</td>
                    <td className="max-w-64 px-3 py-2 text-xs text-slate-600">
                      <span className="flex">
                        <EditNote
                          entryId={e.id}
                          engagementId={e.engagement_id}
                          note={e.note}
                          canEdit={isAdmin || e.staff_id === access.staff!.id}
                        />
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {(isAdmin || e.staff_id === access.staff!.id) && (
                        <DeleteEntryButton entryId={e.id} engagementId={e.engagement_id} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="flex items-baseline justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">By person</h2>
            <span className="text-xs text-slate-400">hours in view</span>
          </div>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {byPerson.size === 0 && (
                <tr>
                  <td className="px-4 py-6 text-center text-slate-400">No hours yet.</td>
                </tr>
              )}
              {[...byPerson.values()]
                .sort((a, b) => b.hours - a.hours)
                .map((p) => (
                  <tr key={p.name}>
                    <td className="px-4 py-2">{p.name}</td>
                    <td className="px-4 py-2 text-right font-mono font-semibold">{fmt(p.hours)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
