import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { closeMonthDate, formatMonthLabel } from "@/lib/close-tracker";
import type { Client, ClientClose, CloseChecklistItem } from "@/lib/types";
import { StartCloseButton } from "./start-close-button";

export const dynamic = "force-dynamic";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const STATUS_LABEL: Record<string, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  done: "Done",
};

const STATUS_STYLE: Record<string, string> = {
  not_started: "bg-slate-100 text-slate-500",
  in_progress: "bg-amber-100 text-amber-700",
  done: "bg-emerald-100 text-emerald-700",
};

export default async function CloseTrackerPage() {
  const supabase = await createClient();
  const monthDate = closeMonthDate();
  const monthLabel = formatMonthLabel(monthDate);

  const { data: clients } = await supabase
    .from("clients")
    .select("id, display_name, service_level, year_end")
    .eq("status", "active")
    .eq("in_close_tracker", true)
    .order("display_name")
    .returns<Pick<Client, "id" | "display_name" | "service_level" | "year_end">[]>();

  const { data: closes } = await supabase
    .from("client_closes")
    .select("id, client_id, status")
    .eq("month_date", monthDate)
    .returns<Pick<ClientClose, "id" | "client_id" | "status">[]>();

  const closeIds = (closes ?? []).map((c) => c.id);
  const { data: items } = closeIds.length
    ? await supabase
        .from("close_checklist_items")
        .select("close_id, is_done, phase")
        .in("close_id", closeIds)
        .returns<Pick<CloseChecklistItem, "close_id" | "is_done" | "phase">[]>()
    : { data: [] as Pick<CloseChecklistItem, "close_id" | "is_done" | "phase">[] };
  const { data: skipRows } = await supabase.from("client_category_skips").select("client_id, category");
  const skippedBy = new Set((skipRows ?? []).map((r) => `${r.client_id}:${r.category}`));
  const clientOfClose = new Map((closes ?? []).map((c) => [c.id, c.client_id]));

  const closeByClient = new Map((closes ?? []).map((c) => [c.client_id, c]));
  const progressByClose = new Map<string, { done: number; total: number }>();
  for (const item of items ?? []) {
    if (skippedBy.has(`${clientOfClose.get(item.close_id)}:${item.phase}`)) continue;
    const p = progressByClose.get(item.close_id) ?? { done: 0, total: 0 };
    p.total += 1;
    if (item.is_done) p.done += 1;
    progressByClose.set(item.close_id, p);
  }

  return (
    <div>
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Close Tracker</h1>
          <p className="mt-1 text-sm text-slate-500">{monthLabel} close, pilot clients.</p>
        </div>
        <Link
          href="/close-tracker/template"
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Master checklist
        </Link>
      </div>

      <ul className="mt-6 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        {clients?.map((client) => {
          const close = closeByClient.get(client.id);
          const progress = close ? progressByClose.get(close.id) : undefined;
          return (
            <li key={client.id} className="flex items-center justify-between px-4 py-3">
              {close ? (
                <Link
                  href={`/close-tracker/${client.id}`}
                  className="text-sm font-medium text-slate-900 hover:text-slate-600"
                >
                  {client.display_name}
                </Link>
              ) : (
                <span className="text-sm font-medium text-slate-900">{client.display_name}</span>
              )}

              <div className="flex items-center gap-3">
                {progress && (
                  <span className="text-xs text-slate-400">
                    {progress.done}/{progress.total} steps
                  </span>
                )}
                {close ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[close.status]}`}
                  >
                    {STATUS_LABEL[close.status]}
                  </span>
                ) : client.service_level === "year_end_only" && client.year_end && client.year_end.slice(0, 2) !== monthDate.slice(5, 7) ? (
                  <span className="text-xs text-slate-400">Year-end only · closes in {MONTH_SHORT[Number(client.year_end.slice(0, 2)) - 1]}</span>
                ) : (
                  <StartCloseButton clientId={client.id} />
                )}
                {client.service_level === "year_end_only" && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Year-end only</span>
                )}
              </div>
            </li>
          );
        })}
        {clients?.length === 0 && (
          <li className="px-4 py-6 text-sm text-slate-500">No active clients yet.</li>
        )}
      </ul>
    </div>
  );
}
