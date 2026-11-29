import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/cleanup";
import type { EngagementStatus } from "@/lib/types";
import { CleanupNav } from "../cleanup-nav";
import { PriorityBoard, type BoardCard, type BoardColumn } from "./priority-board";

export const dynamic = "force-dynamic";

interface OpenEngagement {
  id: string;
  period_label: string;
  scope_label: string;
  status: EngagementStatus;
  assigned_staff_id: string | null;
  priority: number | null;
  sort_order: number;
  clients: { display_name: string } | null;
}

export default async function PrioritiesPage() {
  const access = await getStaffAccess();
  if (!access.staff || !canAccess(access, "cleanup_ops")) redirect("/");
  const isAdmin = access.staff.role === "admin";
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

  const [{ data: openRows }, { data: progress }, { data: hours }] = await Promise.all([
    supabase
      .from("cleanup_engagements")
      .select("id, period_label, scope_label, status, assigned_staff_id, priority, sort_order, clients(display_name)")
      .neq("status", "complete")
      .returns<OpenEngagement[]>(),
    supabase
      .from("cleanup_engagement_progress")
      .select("engagement_id, total, done, blocked")
      .returns<{ engagement_id: string; total: number; done: number; blocked: number }[]>(),
    supabase
      .from("cleanup_engagement_hours")
      .select("engagement_id, total_hours")
      .returns<{ engagement_id: string; total_hours: number }[]>(),
  ]);

  const progressById = new Map((progress ?? []).map((p) => [p.engagement_id, p]));
  const hoursById = new Map((hours ?? []).map((h) => [h.engagement_id, Number(h.total_hours)]));

  const byPriority = (a: OpenEngagement, b: OpenEngagement) =>
    (a.priority ?? Infinity) - (b.priority ?? Infinity) || a.sort_order - b.sort_order;

  const toCard = (e: OpenEngagement): BoardCard => ({
    id: e.id,
    client: e.clients?.display_name ?? "Unknown client",
    year: e.period_label,
    scope: e.scope_label,
    status: e.status,
    done: progressById.get(e.id)?.done ?? 0,
    total: progressById.get(e.id)?.total ?? 0,
    blocked: progressById.get(e.id)?.blocked ?? 0,
    hours: hoursById.get(e.id) ?? 0,
  });

  // ---------------- staff: my open years, in the order set for me ----------------
  if (!isAdmin) {
    const mine = (openRows ?? []).filter((e) => e.assigned_staff_id === access.staff!.id).sort(byPriority);
    return (
      <div className="max-w-3xl space-y-4">
        <div>
          <CleanupNav active="/cleanup-ops/priorities" isAdmin={false} isEarner={isEarner} />
          <h1 className="text-lg font-semibold text-slate-900">My priorities</h1>
          <p className="mt-1 text-sm text-slate-500">
            Your open cleanup years in the order they need to be completed. Work from the top. Brad sets this order, so
            ask him if something should move.
          </p>
        </div>
        <ol className="space-y-2">
          {mine.map((e, i) => {
            const c = toCard(e);
            const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
            return (
              <li key={e.id} className="flex items-start gap-4 rounded-xl border border-slate-200 bg-white p-4">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-semibold text-white">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <Link href={`/cleanup-ops/${e.id}`} className="text-sm font-semibold text-slate-900 hover:text-slate-600">
                    {c.client} · {c.year}
                  </Link>
                  <div className="mt-0.5 text-xs text-slate-500">{c.scope}</div>
                  <div className="mt-2 flex items-center gap-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[c.status]}`}>{STATUS_LABEL[c.status]}</span>
                    <div className="h-1.5 w-32 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-xs text-slate-400">
                      {c.done}/{c.total} steps{c.blocked > 0 && <span className="ml-2 text-red-600">{c.blocked} blocked</span>}
                    </span>
                  </div>
                </div>
                <div className="text-right text-xs text-slate-400">{c.hours ? `${c.hours.toFixed(1).replace(/\.0$/, "")} h logged` : ""}</div>
              </li>
            );
          })}
          {mine.length === 0 && (
            <li className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">
              Nothing open is assigned to you right now.
            </li>
          )}
        </ol>
      </div>
    );
  }

  // ---------------- admin: a column per person, drag to order or reassign ----------------
  const [{ data: staffRows }, { data: grants }] = await Promise.all([
    supabase.from("staff").select("id, full_name, role, active").eq("active", true).order("full_name").returns<{ id: string; full_name: string; role: string; active: boolean }[]>(),
    supabase.from("module_access").select("staff_id").eq("module_key", "cleanup_ops").returns<{ staff_id: string }[]>(),
  ]);

  const grantSet = new Set((grants ?? []).map((g) => g.staff_id));
  const owners = new Set((openRows ?? []).map((e) => e.assigned_staff_id).filter(Boolean) as string[]);
  const people = (staffRows ?? []).filter((s) => grantSet.has(s.id) || owners.has(s.id));

  const columns: BoardColumn[] = [
    { id: null, name: "Unassigned", cards: (openRows ?? []).filter((e) => !e.assigned_staff_id).sort(byPriority).map(toCard) },
    ...people.map((s) => ({
      id: s.id,
      name: s.full_name,
      cards: (openRows ?? []).filter((e) => e.assigned_staff_id === s.id).sort(byPriority).map(toCard),
    })),
  ];

  return (
    <div className="space-y-4">
      <div>
        <CleanupNav active="/cleanup-ops/priorities" isAdmin />
        <h1 className="text-lg font-semibold text-slate-900">Priorities</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Drag a cleanup year up or down to set the order its owner works in (1 is first), or drop it on another
          person&apos;s column to reassign it. Each person only sees their own column, in this order. Use the ▲▼
          arrows if dragging isn&apos;t convenient.
        </p>
      </div>
      <PriorityBoard initial={columns} />
    </div>
  );
}
