import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { closeMonthDate, formatMonthLabel, buildStatementRequestMailto } from "@/lib/close-tracker";
import type { Client, ClientClose, CloseChecklistItem, Staff } from "@/lib/types";
import { StartCloseButton } from "../start-close-button";
import { ChecklistItemRow } from "./checklist-item-row";
import { ChecklistSection } from "./checklist-section";
import { AssignmentSelect } from "./assignment-select";
import { AddTaskInline } from "../task-manager";
import { loadCategories, orderPhases } from "@/lib/close-categories";
import type { DueBasis, Frequency } from "@/lib/close-schedule";
import { ClientTimesheet } from "../../clients/[id]/client-timesheet";

export const dynamic = "force-dynamic";

export default async function ClientClosePage({
  params,
}: {
  params: Promise<{ clientId: string }>;
}) {
  const { clientId } = await params;
  const supabase = await createClient();

  const { data: client } = await supabase
    .from("clients")
    .select("*")
    .eq("id", clientId)
    .maybeSingle<Client>();

  if (!client) notFound();

  const monthDate = closeMonthDate();
  const monthLabel = formatMonthLabel(monthDate);

  const { data: close } = await supabase
    .from("client_closes")
    .select("*")
    .eq("client_id", clientId)
    .eq("month_date", monthDate)
    .maybeSingle<ClientClose>();

  const { data: items } = close
    ? await supabase
        .from("close_checklist_items")
        .select("*")
        .eq("close_id", close.id)
        .order("sort_order")
        .returns<CloseChecklistItem[]>()
    : { data: [] as CloseChecklistItem[] };

  const { data: staffList } = await supabase
    .from("staff")
    .select("id, auth_user_id, full_name, email, role, active")
    .eq("active", true)
    .order("full_name")
    .returns<Staff[]>();

  const { data: mailRows } =
    items && items.length > 0
      ? await supabase
          .from("close_item_emails")
          .select("id, item_id, subject, from_name, web_link")
          .in("item_id", items.map((i) => i.id))
          .returns<{ id: string; item_id: string; subject: string | null; from_name: string | null; web_link: string | null }[]>()
      : { data: [] as { id: string; item_id: string; subject: string | null; from_name: string | null; web_link: string | null }[] };
  const nameById = new Map((staffList ?? []).map((s) => [s.id, s.full_name]));
  const assigneeOf = (i: CloseChecklistItem) =>
    nameById.get(i.assignee_staff_id ?? (i.role === "preparer" ? close?.preparer_staff_id : close?.reviewer_staff_id) ?? "") ?? null;
  const cats = await loadCategories(supabase);
  // Every category is a drop target; empty ones only show while a task is being dragged.
  const allPhases = orderPhases([...(items ?? []).map((i) => i.phase), ...cats.map((c) => c.name)], cats);
  const mailto = buildStatementRequestMailto(client, monthLabel);

  // The standing tasks behind this month's steps, so their repeat schedule can be edited right here.
  const { data: extras } = await supabase
    .from("client_close_extra_tasks")
    .select("id, frequency, only_months, anchor_date, once_month, due_basis, due_offset_days, due_day")
    .eq("client_id", clientId)
    .eq("active", true);
  const extraById = new Map((extras ?? []).map((e) => [e.id as string, e as { frequency: Frequency; only_months: number[] | null; anchor_date: string | null; once_month: string | null; due_basis: DueBasis | null; due_offset_days: number; due_day: number | null }]));
  const { data: skipRows } = await supabase.from("client_category_skips").select("category").eq("client_id", clientId);
  const skippedCats = new Set((skipRows ?? []).map((r) => r.category as string));
  const soonLimitFor = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
  };

  return (
    <div className="space-y-4">
      <Link href="/close-tracker" className="text-sm text-slate-500 hover:text-slate-900">
        ← Close Tracker
      </Link>

      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-6">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{client.display_name}</h1>
          <p className="mt-0.5 text-sm text-slate-500">{monthLabel} close</p>
        </div>
        <div className="flex gap-2">
          {mailto && (
            <a
              href={mailto}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Request statements
            </a>
          )}
        </div>
      </div>

      <details className="rounded-xl border border-slate-200 bg-white p-5" open>
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Log your time on {client.display_name}</summary>
        <div className="mt-4">
          <ClientTimesheet clientId={client.id} clientName={client.display_name} />
        </div>
      </details>

      {!close ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center">
          <p className="text-sm text-slate-500">No close started for {monthLabel} yet.</p>
          <div className="mt-3 flex justify-center">
            <StartCloseButton clientId={client.id} />
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <span className="text-xs uppercase tracking-wide text-slate-400">Preparer</span>
              <AssignmentSelect
                closeId={close.id}
                clientId={client.id}
                field="preparer_staff_id"
                staffList={staffList ?? []}
                value={close.preparer_staff_id}
              />
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <span className="text-xs uppercase tracking-wide text-slate-400">Reviewer</span>
              <AssignmentSelect
                closeId={close.id}
                clientId={client.id}
                field="reviewer_staff_id"
                staffList={staffList ?? []}
                value={close.reviewer_staff_id}
              />
            </div>
          </div>

          <AddTaskInline scope={{ kind: "close", closeId: close.id, clientId: client.id }} people={(staffList ?? []).map((s) => ({ id: s.id, name: s.full_name }))} />

          {allPhases.map((phase) => {
            const row = (item: CloseChecklistItem) => (
              <ChecklistItemRow
                key={item.id}
                item={item}
                closeId={close.id}
                clientId={client.id}
                context={`${client.display_name}, ${monthLabel} close`}
                assignee={assigneeOf(item)}
                series={item.source_extra_id ? (extraById.get(item.source_extra_id) ?? null) : null}
                people={(staffList ?? []).map((s) => ({ id: s.id, name: s.full_name }))}
                emails={(mailRows ?? []).filter((m) => m.item_id === item.id).map((m) => ({ id: m.id, subject: m.subject ?? "(no subject)", fromName: m.from_name ?? "", webLink: m.web_link }))}
              />
            );
            const mine = (items ?? []).filter((i) => i.phase === phase);
            // Due soon = overdue or due within a week; later = further out; completed = ticked off.
            const limit = soonLimitFor(cats.find((c) => c.name === phase)?.soon_days ?? 7);
            const soon = mine.filter((i) => !i.is_done && (!i.due_date || i.due_date <= limit));
            const later = mine.filter((i) => !i.is_done && i.due_date && i.due_date > limit);
            const done = mine.filter((i) => i.is_done);
            return (
              <ChecklistSection
                key={phase}
                phase={phase}
                skipped={skippedCats.has(phase)}
                closeId={close.id}
                clientId={client.id}
                soon={soon.map(row)}
                later={later.map(row)}
                done={done.map(row)}
                counts={{ soon: soon.length, later: later.length, done: done.length }}
              />
            );
          })}
        </>
      )}
    </div>
  );
}
