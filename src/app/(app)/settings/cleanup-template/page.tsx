import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { SettingsNav } from "../settings-nav";
import { TemplateEditor, type TemplateItemRow } from "./template-editor";

export const dynamic = "force-dynamic";

export default async function CleanupTemplatePage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/");

  const supabase = await createClient();
  const { data: template } = await supabase
    .from("cleanup_checklist_templates")
    .select("id, name")
    .eq("is_default", true)
    .eq("active", true)
    .maybeSingle<{ id: string; name: string }>();

  const { data: items } = template
    ? await supabase
        .from("cleanup_checklist_template_items")
        .select("id, phase, title, sort_order, admin_only")
        .eq("template_id", template.id)
        .order("sort_order")
        .returns<TemplateItemRow[]>()
    : { data: [] as TemplateItemRow[] };

  // phases in numeric order ("1. Intake", "2. Opening Balances", ...)
  const phaseNumber = (p: string) => Number(/^\s*(\d+)/.exec(p)?.[1] ?? Number.MAX_SAFE_INTEGER);
  const phases = [...new Set((items ?? []).map((i) => i.phase))].sort((a, b) => phaseNumber(a) - phaseNumber(b));

  return (
    <div>
      <SettingsNav active="/settings/cleanup-template" />
      <h1 className="text-lg font-semibold text-slate-900">Default cleanup checklist</h1>
      <p className="mt-1 text-sm text-slate-500">
        {template ? template.name : "No default template"} — applied to every <em>new</em> cleanup year. Editing it
        doesn&apos;t touch checklists already in flight.
      </p>
      <TemplateEditor phases={phases} items={items ?? []} />
    </div>
  );
}
