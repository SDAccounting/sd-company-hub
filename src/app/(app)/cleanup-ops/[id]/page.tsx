import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import { ACCOUNT_KIND_LABEL, engagementTitle } from "@/lib/cleanup";
import type { CleanupAccount, CleanupChecklistItem, CleanupEngagement } from "@/lib/types";
import { EngagementControls } from "./engagement-controls";
import { ChecklistRow } from "./checklist-row";
import { HoursForm } from "./hours-form";

export const dynamic = "force-dynamic";

interface EngagementWithClient extends CleanupEngagement {
  clients: { id: string; display_name: string } | null;
}

interface HoursRow {
  id: string;
  entry_date: string;
  hours: number;
  note: string | null;
  staff: { full_name: string } | null;
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
        <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
      </span>
      <span className="text-xs text-slate-400">
        {done}/{total}
      </span>
    </span>
  );
}

export default async function EngagementPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await getStaffAccess();
  if (!access.staff || !canAccess(access, "cleanup_ops")) redirect("/");

  const { id } = await params;
  const supabase = await createClient();

  const { data: engagement } = await supabase
    .from("cleanup_engagements")
    .select("*, clients(id, display_name)")
    .eq("id", id)
    .maybeSingle<EngagementWithClient>();
  if (!engagement || !engagement.clients) notFound();

  const [{ data: accounts }, { data: items }, { data: staffList }, { data: hours }, { data: category }] =
    await Promise.all([
      supabase
        .from("cleanup_engagement_accounts")
        .select("*")
        .eq("engagement_id", id)
        .order("sort_order")
        .returns<CleanupAccount[]>(),
      supabase
        .from("cleanup_checklist_items")
        .select("*")
        .eq("engagement_id", id)
        .order("sort_order")
        .returns<CleanupChecklistItem[]>(),
      supabase.from("staff").select("id, full_name, active").order("full_name"),
      supabase
        .from("time_entries")
        .select("id, entry_date, hours, note, staff(full_name)")
        .eq("engagement_id", id)
        .gt("hours", 0)
        .order("entry_date", { ascending: false })
        .returns<HoursRow[]>(),
      supabase.from("timesheet_categories").select("id").eq("name", "Cleanup").maybeSingle<{ id: string }>(),
    ]);

  const staffNames = new Map((staffList ?? []).map((s) => [s.id, s.full_name as string]));
  const activeStaff = (staffList ?? []).filter((s) => s.active).map((s) => ({ id: s.id, full_name: s.full_name }));

  const allItems = items ?? [];
  const totalDone = allItems.filter((i) => i.is_done).length;
  const totalHours = (hours ?? []).reduce((sum, h) => sum + Number(h.hours), 0);
  const seesAllHours = access.staff.role === "admin" || access.staff.role === "manager";

  // One collapsible section per account, plus "General" for steps not tied
  // to an account. Only the first section with open steps starts expanded
  // so a 50-step engagement doesn't read as a wall of checkboxes.
  const sections = [
    { key: "general", title: "General", subtitle: null as string | null, items: allItems.filter((i) => !i.account_id) },
    ...(accounts ?? []).map((a) => ({
      key: a.id,
      title: a.name,
      subtitle: ACCOUNT_KIND_LABEL[a.kind],
      items: allItems.filter((i) => i.account_id === a.id),
    })),
  ].filter((s) => s.items.length > 0);
  const firstOpenKey = sections.find((s) => s.items.some((i) => !i.is_done))?.key;

  return (
    <div className="space-y-4">
      <Link href="/cleanup-ops" className="text-sm text-slate-500 hover:text-slate-900">
        ← Cleanup Ops
      </Link>

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Link
              href={`/clients/${engagement.clients.id}`}
              className="text-xl font-bold text-slate-900 hover:text-slate-600"
            >
              {engagement.clients.display_name}
            </Link>
            <p className="mt-0.5 text-sm text-slate-500">{engagementTitle(engagement)}</p>
            <div className="mt-2">
              <ProgressBar done={totalDone} total={allItems.length} />
            </div>
          </div>
          <EngagementControls
            engagementId={engagement.id}
            status={engagement.status}
            assigneeId={engagement.assigned_staff_id}
            staffList={activeStaff}
          />
        </div>
        {engagement.notes && <p className="mt-4 whitespace-pre-wrap text-sm text-slate-600">{engagement.notes}</p>}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Hours</h2>
          <span className="text-xs font-medium text-slate-500">
            {totalHours.toFixed(2)} hrs {seesAllHours ? "total" : "(yours)"}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-400">Logged here, these also appear on your weekly timesheet.</p>
        <div className="mt-3">
          <HoursForm clientId={engagement.clients.id} categoryId={category?.id ?? null} engagementId={engagement.id} />
        </div>
        {hours && hours.length > 0 && (
          <ul className="mt-4 divide-y divide-slate-100">
            {hours.slice(0, 8).map((h) => (
              <li key={h.id} className="flex items-center justify-between py-2 text-sm">
                <span>
                  <span className="font-medium text-slate-900">{h.entry_date}</span>
                  {h.note && <span className="ml-2 text-slate-400">— {h.note}</span>}
                </span>
                <span className="flex items-center gap-3 text-xs text-slate-400">
                  {seesAllHours && <span>{h.staff?.full_name}</span>}
                  <span className="font-medium text-slate-700">{h.hours} hrs</span>
                </span>
              </li>
            ))}
            {hours.length > 8 && (
              <li className="py-2 text-xs text-slate-400">+ {hours.length - 8} earlier entries</li>
            )}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        {sections.map((section) => {
          const done = section.items.filter((i) => i.is_done).length;
          const phases = Array.from(new Set(section.items.map((i) => i.phase)));
          return (
            <details
              key={section.key}
              open={section.key === firstOpenKey}
              className="group rounded-xl border border-slate-200 bg-white"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3">
                <span>
                  <span className="text-sm font-semibold text-slate-900">{section.title}</span>
                  {section.subtitle && <span className="ml-2 text-xs text-slate-400">{section.subtitle}</span>}
                </span>
                <ProgressBar done={done} total={section.items.length} />
              </summary>
              <div className="border-t border-slate-100 px-5 pb-3">
                {phases.map((phase) => (
                  <div key={phase} className="mt-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{phase}</h3>
                    <ul className="mt-1 divide-y divide-slate-100">
                      {section.items
                        .filter((i) => i.phase === phase)
                        .map((item) => (
                          <ChecklistRow
                            key={item.id}
                            item={item}
                            engagementId={engagement.id}
                            doneByName={item.done_by ? staffNames.get(item.done_by) ?? null : null}
                          />
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          );
        })}
        {sections.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-500">
            No checklist steps on this engagement yet.
          </div>
        )}
      </div>
    </div>
  );
}
