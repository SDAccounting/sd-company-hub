import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import { createAdminClient } from "@/lib/supabase/admin";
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
            Your open cleanup years in the order you&apos;ll work them (1 is first). Drag a year up or down to change
            the order, or use the ▲▼ arrows. Only you and Brad see your order.
          </p>
        </div>
        {mine.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">
            Nothing open is assigned to you right now.
          </div>
        ) : (
          <PriorityBoard initial={[{ id: access.staff.id, name: "My open years", cards: mine.map(toCard) }]} />
        )}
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
