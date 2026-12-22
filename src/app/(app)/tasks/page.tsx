import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { DocketRow, type DocketItem } from "./docket-row";

export const dynamic = "force-dynamic";

interface Row {
  id: string;
  title: string;
  role: "preparer" | "reviewer";
  due_date: string | null;
  is_done: boolean;
  how_to: string | null;
  claude_skill: string | null;
  client_closes: {
    id: string;
    client_id: string;
    month_date: string;
    preparer_staff_id: string | null;
    reviewer_staff_id: string | null;
    clients: { display_name: string; claude_folder_url: string | null } | null;
  } | null;
}

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ all?: string }> }) {
  const { all } = await searchParams;
  const access = await getStaffAccess();
  const me = access.staff;
  const canSeeAll = me?.role === "admin" || me?.role === "manager";
  const showAll = canSeeAll && all === "1";

  const supabase = await createClient();
  const { data } = await supabase
    .from("close_checklist_items")
    .select(
      "id, title, role, due_date, is_done, how_to, claude_skill, client_closes!inner(id, client_id, month_date, preparer_staff_id, reviewer_staff_id, clients(display_name, claude_folder_url))",
    )
    .eq("is_done", false)
    .order("due_date", { ascending: true, nullsFirst: false })
    .returns<Row[]>();

  const rows = (data ?? []).filter((r) => {
    if (showAll) return true;
    const c = r.client_closes;
    if (!c || !me) return false;
    return r.role === "preparer" ? c.preparer_staff_id === me.id : c.reviewer_staff_id === me.id;
  });

  const today = new Date();
  const todayStr = iso(today);
  const weekEnd = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7);
  const weekStr = iso(weekEnd);

  const items: DocketItem[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    role: r.role,
    due_date: r.due_date,
    how_to: r.how_to,
    claude_skill: r.claude_skill,
    closeId: r.client_closes!.id,
    clientId: r.client_closes!.client_id,
    clientName: r.client_closes!.clients?.display_name ?? "Client",
    claudeFolderUrl: r.client_closes!.clients?.claude_folder_url ?? null,
  }));

  const groups: { label: string; tone: string; list: DocketItem[] }[] = [
    { label: "Overdue", tone: "text-red-600", list: items.filter((i) => i.due_date && i.due_date < todayStr) },
    { label: "Due this week", tone: "text-amber-600", list: items.filter((i) => i.due_date && i.due_date >= todayStr && i.due_date <= weekStr) },
    { label: "Later", tone: "text-slate-400", list: items.filter((i) => i.due_date && i.due_date > weekStr) },
    { label: "No due date", tone: "text-slate-400", list: items.filter((i) => !i.due_date) },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Task tracker</h1>
          <p className="mt-1 text-sm text-slate-500">
            {showAll ? "Every open close task." : "Your open close tasks, by due date. Tasks follow the preparer and reviewer picked on each close."}
          </p>
        </div>
        {canSeeAll && (
          <Link
            href={showAll ? "/tasks" : "/tasks?all=1"}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {showAll ? "Just mine" : "Show everyone's"}
          </Link>
        )}
      </div>

      {items.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Nothing open. Tasks appear here once a close is started and you&apos;re picked as its preparer or reviewer.
        </div>
      )}

      {groups
        .filter((g) => g.list.length > 0)
        .map((g) => (
          <div key={g.label} className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className={`text-xs font-semibold uppercase tracking-wide ${g.tone}`}>
              {g.label} ({g.list.length})
            </h2>
            <ul className="mt-2 divide-y divide-slate-100">
              {g.list.map((i) => (
                <DocketRow key={i.id} item={i} />
              ))}
            </ul>
          </div>
        ))}
    </div>
  );
}
