import type { createClient } from "@/lib/supabase/server";
import { accountItems, generalItems, loadStampSources } from "./cleanup-stamp";
import type { CleanupAccountKind } from "./types";

type Db = Awaited<ReturnType<typeof createClient>>;

export interface NewEngagementInput {
  clientId: string;
  periodLabel: string;
  scopeLabel: string;
  periodStart?: string | null;
  periodEnd?: string | null;
  assignedStaffId?: string | null;
  accounts?: { kind: CleanupAccountKind; name: string }[];
  proposalSlug?: string | null;
  proposalRef?: string | null;
}

/**
 * Creates an engagement with its accounts and full checklist (the default
 * template plus each account's own steps). If any step fails the whole
 * engagement is removed again so nothing half-built is left behind.
 */
export async function createEngagementRecord(
  db: Db,
  input: NewEngagementInput,
): Promise<{ id: string; error?: undefined } | { id?: undefined; error: string }> {
  const { data: last } = await db
    .from("cleanup_engagements")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle<{ sort_order: number }>();

  const { data: engagement, error } = await db
    .from("cleanup_engagements")
    .insert({
      client_id: input.clientId,
      period_label: input.periodLabel,
      scope_label: input.scopeLabel,
      period_start: input.periodStart ?? null,
      period_end: input.periodEnd ?? null,
      assigned_staff_id: input.assignedStaffId ?? null,
      sort_order: (last?.sort_order ?? 0) + 10,
      ignition_proposal_slug: input.proposalSlug ?? null,
      ignition_proposal_ref: input.proposalRef ?? null,
    })
    .select("id")
    .single<{ id: string }>();
  if (error || !engagement) return { error: error?.message ?? "Couldn't create the engagement." };

  async function undo(message: string) {
    await db.from("cleanup_engagements").delete().eq("id", engagement!.id);
    return { error: message };
  }

  const sources = await loadStampSources(db);
  const accounts = input.accounts ?? [];

  let created: { id: string; kind: CleanupAccountKind; sort_order: number }[] = [];
  if (accounts.length > 0) {
    const { data, error: accountError } = await db
      .from("cleanup_engagement_accounts")
      .insert(accounts.map((a, i) => ({ engagement_id: engagement.id, kind: a.kind, name: a.name, sort_order: (i + 1) * 10 })))
      .select("id, kind, sort_order")
      .returns<{ id: string; kind: CleanupAccountKind; sort_order: number }[]>();
    if (accountError || !data) return undo(accountError?.message ?? "Couldn't add the accounts.");
    created = data.sort((a, b) => a.sort_order - b.sort_order);
  }

  const items = [
    ...generalItems(engagement.id, sources),
    ...created.flatMap((a, i) => accountItems(engagement.id, a, i + 1, sources)),
  ];
  if (items.length > 0) {
    const { error: itemsError } = await db.from("cleanup_checklist_items").insert(items);
    if (itemsError) return undo(itemsError.message);
  }

  return { id: engagement.id };
}
