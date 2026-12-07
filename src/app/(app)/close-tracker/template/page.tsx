import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { staffPeople } from "@/lib/close-people";
import { TaskManager, type EditableTask } from "../task-manager";
import { CategoryManager } from "../category-manager";

export const dynamic = "force-dynamic";

export default async function TemplatePage() {
  const supabase = await createClient();
  const { data: template } = await supabase
    .from("close_checklist_templates")
    .select("id")
    .eq("is_default", true)
    .maybeSingle();
  const { data: items } = template
    ? await supabase
        .from("close_checklist_template_items")
        .select("id, phase, title, sort_order, frequency, only_months, anchor_date, once_month, role, due_basis, due_offset_days, due_day, assignee_staff_id, how_to, claude_skill, checklist")
        .eq("template_id", template.id)
        .order("sort_order")
        .returns<EditableTask[]>()
    : { data: [] as EditableTask[] };

  return (
    <div className="space-y-4">
      <Link href="/close-tracker" className="text-sm text-slate-500 hover:text-slate-900">
        ← Close Tracker
      </Link>
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-bold text-slate-900">Master checklist</h1>
        <p className="mt-1 text-sm text-slate-500">
          These tasks go into every client&apos;s close. Changes apply to closes started from now on; closes already
          started keep their own copy. Each client&apos;s account reconciliations and its own extra tasks are added on top.
        </p>
      </div>
      <CategoryManager />
      <TaskManager scope={{ kind: "template" }} tasks={items ?? []} schedulable people={await staffPeople(supabase)} />
    </div>
  );
}
