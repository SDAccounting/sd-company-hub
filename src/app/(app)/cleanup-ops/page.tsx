import Link from "next/link";
import { Fragment } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/cleanup";
import type { CleanupEngagement, EngagementStatus } from "@/lib/types";
import { CleanupNav } from "./cleanup-nav";

export const dynamic = "force-dynamic";

interface EngagementRow extends CleanupEngagement {
  clients: { display_name: string } | null;
  staff: { full_name: string } | null;
}

interface Progress {
  engagement_id: string;
  total: number;
  done: number;
  blocked: number;
  last_activity_at: string | null;
}

interface HoursSummary {
  engagement_id: string;
  total_hours: number;
}

export default async function CleanupOpsPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string }>;
}) {
  const access = await getStaffAccess();
  if (!access.staff || !canAccess(access, "cleanup_ops")) redirect("/");

  const { show } = await searchParams;
  const showComplete = show === "all";

  const supabase = await createClient();

  let query = supabase
    .from("cleanup_engagements")
    .select("*, clients(display_name), staff:assigned_staff_id(full_name)")
    .order("sort_order");
  if (!showComplete) query = query.neq("status", "complete");
  const { data: engagements } = await query.returns<EngagementRow[]>();

  const { data: progress } = await supabase
    .from("cleanup_engagement_progress")
    .select("engagement_id, total, done, blocked, last_activity_at")
    .returns<Progress[]>();
  const progressById = new Map((progress ?? []).map((p) => [p.engagement_id, p]));

  const { data: hoursRows } = await supabase
    .from("cleanup_engagement_hours")
    .select("engagement_id, total_hours")
    .returns<HoursSummary[]>();
  const hoursById = new Map((hoursRows ?? []).map((h) => [h.engagement_id, Number(h.total_hours)]));

  const { data: nextRows } = await supabase
    .from("cleanup_engagement_next_step")
    .select("engagement_id, phase, title, is_blocked, note")
    .returns<{ engagement_id: string; phase: string; title: string; is_blocked: boolean; note: string | null }[]>();
  const nextById = new Map((nextRows ?? []).map((n) => [n.engagement_id, n]));

  let isEarner = false;
  if (access.staff.role !== "admin") {
    const { data: sf } = await createAdminClient()
      .from("cleanup_staff_finance")
      .select("earns_commission")
      .eq("staff_id", access.staff.id)
      .maybeSingle<{ earns_commission: boolean }>();
    isEarner = !!sf?.earns_commission;
  }

  let intakeCount = 0;
  if (access.staff.role === "admin") {
    const { count } = await supabase
      .from("cleanup_intake_queue")
      .select("*", { count: "exact", head: true })
      .eq("status", "pending");
    intakeCount = count ?? 0;
  }

  const byClient = new Map<string, EngagementRow[]>();
  for (const e of engagements ?? []) {
    const name = e.clients?.display_name ?? "Unknown client";
    byClient.set(name, [...(byClient.get(name) ?? []), e]);
  }
  const clientNames = [...byClient.keys()].sort((a, b) => a.localeCompare(b));

  return (
    <div>
      <CleanupNav active="/cleanup-ops" isAdmin={access.staff.role === "admin"} isEarner={isEarner} intakeCount={intakeCount} />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Cleanup Ops</h1>
          <p className="mt-1 text-sm text-slate-500">
            One row per client per cleanup year. Hours logged on an engagement also land on your timesheet.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <Link
            href={showComplete ? "/cleanup-ops" : "/cleanup-ops?show=all"}
            className="text-sm text-slate-500 hover:text-slate-900"
          >
            {showComplete ? "Hide completed" : "Show completed"}
          </Link>
          {access.staff.role === "admin" && (
            <Link
              href="/cleanup-ops/new"
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              Add engagement
            </Link>
          )}
        </div>
      </div>

      <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-medium">Client / Year</th>
              <th className="px-3 py-3 font-medium">Engagement</th>
              <th className="px-3 py-3 font-medium">Assigned</th>
              <th className="px-3 py-3 font-medium">Status</th>
              <th className="px-3 py-3 font-medium">Checklist</th>
              <th className="px-3 py-3 font-medium">Next step</th>
              <th className="px-3 py-3 text-right font-medium">Hours</th>
              <th className="px-3 py-3 font-medium">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {clientNames.map((name) => (
              <Fragment key={name}>
                {byClient.get(name)!.map((e, i) => {
                  const p = progressById.get(e.id);
                  const pct = p && p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
                  return (
                    <tr key={e.id} className={`border-slate-100 ${i === 0 ? "border-t-2 border-slate-200" : "border-t"}`}>
                      <td className="px-4 py-3 align-top">
                        {i === 0 && <div className="font-semibold text-slate-900">{name}</div>}
                        <div className="text-xs text-slate-400">{e.period_label}</div>
                      </td>
                      <td className="px-3 py-3 align-top">
                        <Link href={`/cleanup-ops/${e.id}`} className="text-slate-700 hover:text-slate-900">
                          {e.scope_label || e.period_label}
                        </Link>
                      </td>
                      <td className="px-3 py-3 align-top text-slate-600">{e.staff?.full_name ?? "—"}</td>
                      <td className="px-3 py-3 align-top">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[e.status as EngagementStatus]}`}
                        >
                          {STATUS_LABEL[e.status as EngagementStatus]}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-top">
                        {p ? (
                          <div className="w-32">
                            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                            </div>
                            <div className="mt-1 text-xs text-slate-400">
                              {p.done}/{p.total}
                              {p.blocked > 0 && <span className="ml-2 text-red-500">{p.blocked} blocked</span>}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </td>
                      <td className="max-w-64 px-3 py-3 align-top text-xs">
                        {nextById.get(e.id) ? (
                          <>
                            <div className={nextById.get(e.id)!.is_blocked ? "text-red-600" : "text-slate-700"}>
                              {nextById.get(e.id)!.title}
                              {nextById.get(e.id)!.is_blocked && (
                                <span className="ml-1.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-700">blocked</span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {nextById.get(e.id)!.note ? nextById.get(e.id)!.note : nextById.get(e.id)!.phase}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-300">{progressById.get(e.id)?.total ? "all steps done" : "—"}</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right align-top font-mono text-xs text-slate-700">
                        {hoursById.get(e.id) ? hoursById.get(e.id)!.toFixed(2).replace(/\.00$/, "") : "—"}
                      </td>
                      <td className="px-3 py-3 align-top text-xs text-slate-500">
                        {p?.last_activity_at ? p.last_activity_at.slice(0, 10) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
            {clientNames.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-sm text-slate-500">
                  No engagements yet. They appear here once the Cleanup Ops data has been imported.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
