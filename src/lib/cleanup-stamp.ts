import type { createClient } from "@/lib/supabase/server";
import type { CleanupAccountKind } from "./types";

type Db = Awaited<ReturnType<typeof createClient>>;

interface TemplateItem {
  phase: string;
  title: string;
  sort_order: number;
  admin_only: boolean;
}

interface Spec {
  kind: CleanupAccountKind;
  phase: string;
  title: string;
  sort_order: number;
}

export interface StampSources {
  templateItems: TemplateItem[];
  specs: Spec[];
}

export async function loadStampSources(db: Db): Promise<StampSources> {
  const { data: template } = await db
    .from("cleanup_checklist_templates")
    .select("id")
    .eq("is_default", true)
    .eq("active", true)
    .maybeSingle<{ id: string }>();

  const { data: templateItems } = template
    ? await db
        .from("cleanup_checklist_template_items")
        .select("phase, title, sort_order, admin_only")
        .eq("template_id", template.id)
        .order("sort_order")
        .returns<TemplateItem[]>()
    : { data: [] as TemplateItem[] };

  const { data: specs } = await db
    .from("cleanup_account_task_specs")
    .select("kind, phase, title, sort_order")
    .returns<Spec[]>();

  return { templateItems: templateItems ?? [], specs: specs ?? [] };
}

/** The engagement-wide steps: a straight copy of the default template. */
export function generalItems(engagementId: string, sources: StampSources) {
  return sources.templateItems.map((t) => ({
    engagement_id: engagementId,
    account_id: null,
    phase: t.phase,
    title: t.title,
    sort_order: t.sort_order,
    admin_only: t.admin_only,
  }));
}

/**
 * The steps one account gets (e.g. statements received / categorized /
 * reconciled for a bank account). They sit just after the template's own
 * steps in the matching phase, spaced by the account's position, which is
 * exactly how the old Cleanup Ops app numbered them.
 */
export function accountItems(
  engagementId: string,
  account: { id: string; kind: CleanupAccountKind },
  position: number,
  sources: StampSources,
) {
  const phaseMax = new Map<string, number>();
  for (const t of sources.templateItems) {
    phaseMax.set(t.phase, Math.max(phaseMax.get(t.phase) ?? 0, t.sort_order));
  }
  return sources.specs
    .filter((s) => s.kind === account.kind)
    .map((s) => ({
      engagement_id: engagementId,
      account_id: account.id,
      phase: s.phase,
      title: s.title,
      sort_order: (phaseMax.get(s.phase) ?? 0) + position * s.sort_order,
    }));
}
