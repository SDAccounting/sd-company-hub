import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { staffPeople } from "@/lib/close-people";
import { TaskManager, type EditableTask } from "../../task-manager";

export const dynamic = "force-dynamic";

export default async function ClientTasksPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("id, display_name").eq("id", clientId).maybeSingle();
  if (!client) notFound();

  const { data: tasks } = await supabase
    .from("client_close_extra_tasks")
    .select("id, phase, title, sort_order, frequency, only_months, anchor_date, once_month, role, due_basis, due_offset_days, due_day, assignee_staff_id, how_to, claude_skill, checklist")
    .eq("client_id", clientId)
    .eq("active", true)
    .order("sort_order")
    .returns<EditableTask[]>();

  return (
    <div className="space-y-4">
      <Link href={`/close-tracker/${clientId}`} className="text-sm text-slate-500 hover:text-slate-900">
        ← {client.display_name} close
      </Link>
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-bold text-slate-900">{client.display_name}: standing tasks</h1>
        <p className="mt-1 text-sm text-slate-500">
          Tasks that only apply to this client, added to its close on top of the master checklist. They are copied into a
          close when it&apos;s started, so changes show up from the next close. To change this month&apos;s close only,
          edit it on the close page.
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Not every task on the close is listed here. The &ldquo;Fetch … statement&rdquo; and &ldquo;Reconcile …&rdquo; tasks are made automatically, one pair for each account on the{" "}
          <Link href={`/clients/${clientId}`} className="underline hover:text-slate-800">
            client&apos;s page
          </Link>
          , so change those there. The rest come from the master template.
        </p>
      </div>
      <TaskManager scope={{ kind: "extra", clientId }} tasks={tasks ?? []} schedulable people={await staffPeople(supabase)} />
    </div>
  );
}
