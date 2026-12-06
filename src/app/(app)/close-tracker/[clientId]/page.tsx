import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { closeMonthDate, formatMonthLabel, buildStatementRequestMailto } from "@/lib/close-tracker";
import type { Client, ClientClose, CloseChecklistItem, Staff } from "@/lib/types";
import { StartCloseButton } from "../start-close-button";
import { ChecklistItemRow } from "./checklist-item-row";
import { AssignmentSelect } from "./assignment-select";
import { TaskManager, type EditableTask } from "../task-manager";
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
  const phases = Array.from(new Set((items ?? []).map((i) => i.phase)));
  const mailto = buildStatementRequestMailto(client, monthLabel);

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
          <Link
            href={`/close-tracker/${client.id}/tasks`}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Standing tasks
          </Link>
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

          {phases.map((phase) => (
            <div key={phase} className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{phase}</h2>
              <ul className="mt-3 divide-y divide-slate-100">
                {items!
                  .filter((i) => i.phase === phase)
                  .map((item) => (
                    <ChecklistItemRow
                      key={item.id}
                      item={item}
                      closeId={close.id}
                      clientId={client.id}
                      context={`${client.display_name}, ${monthLabel} close`}
                      assignee={assigneeOf(item)}
                      emails={(mailRows ?? []).filter((m) => m.item_id === item.id).map((m) => ({ id: m.id, subject: m.subject ?? "(no subject)", fromName: m.from_name ?? "", webLink: m.web_link }))}
                    />
                  ))}
              </ul>
            </div>
          ))}

          <details className="rounded-xl border border-slate-200 bg-white p-5">
            <summary className="cursor-pointer text-sm font-medium text-slate-700">
              Edit this month&apos;s checklist (add, rename or delete tasks for {monthLabel} only)
            </summary>
            <div className="mt-4">
              <TaskManager
                scope={{ kind: "close", closeId: close.id, clientId: client.id }}
                tasks={(items ?? []).map<EditableTask>((i) => ({
                  id: i.id,
                  phase: i.phase,
                  title: i.title,
                  frequency: "monthly",
                  only_months: null,
                  anchor_date: null,
                  once_month: null,
                  role: i.role,
                  due_basis: null,
                  due_offset_days: 0,
                  assignee_staff_id: i.assignee_staff_id,
                  due_date: i.due_date,
                  how_to: i.how_to,
                  claude_skill: i.claude_skill,
                }))}
                schedulable={false}
                people={(staffList ?? []).map((s) => ({ id: s.id, name: s.full_name }))}
              />
            </div>
          </details>
        </>
      )}
    </div>
  );
}
