import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import { ACCOUNT_KIND_LABEL, engagementTitle } from "@/lib/cleanup";
import type { CleanupAccount, CleanupChecklistItem, CleanupEngagement } from "@/lib/types";
import { EngagementControls } from "./engagement-controls";
import { ChecklistRow } from "./checklist-row";
import { HoursForm } from "./hours-form";
import { AddStepForm } from "./add-step-form";
import { AddAccountForm } from "./add-account-form";
import { DeleteEngagement } from "./delete-engagement";
import { BillingPanel } from "./billing-panel";
import { loadFinanceContext } from "@/lib/cleanup-finance-data";
import { money2, type BillingRow, type ExtraFeeRow } from "@/lib/cleanup-finance";
import { DeleteEntryButton } from "./delete-entry-button";
import { EditNote } from "./edit-note";

export const dynamic = "force-dynamic";

const LOG_PREVIEW = 6;

interface EngagementWithClient extends CleanupEngagement {
  clients: { id: string; display_name: string } | null;
}

interface HoursRow {
  id: string;
  entry_date: string;
  hours: number;
  note: string | null;
  staff_id: string;
  staff: { full_name: string } | null;
}

function StatCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 text-xl font-semibold text-slate-900">{children}</div>
    </div>
  );
}

function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString("en-CA", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// Phases are numbered in the old tracker ("1. Intake & Documents"); don't
// double-number if the stored phase name already carries its own number.
function phaseHeading(phase: string, index: number) {
  return /^\s*\d+[.)]/.test(phase) ? phase : `${index + 1}. ${phase}`;
}

export default async function EngagementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ completed?: string; log?: string }>;
}) {
  const access = await getStaffAccess();
  if (!access.staff || !canAccess(access, "cleanup_ops")) redirect("/");

  const { id } = await params;
  const { completed, log } = await searchParams;
  const showCompleted = completed === "1";
  const showAllLog = log === "all";
  const supabase = await createClient();

  const { data: engagement } = await supabase
    .from("cleanup_engagements")
    .select("*, clients(id, display_name)")
    .eq("id", id)
    .maybeSingle<EngagementWithClient>();
  if (!engagement || !engagement.clients) notFound();

  const [{ data: accounts }, { data: items }, { data: staffList }, { data: hours }, { data: category }] =
    await Promise.all([
      supabase
        .from("cleanup_engagement_accounts")
        .select("*")
        .eq("engagement_id", id)
        .order("sort_order")
        .returns<CleanupAccount[]>(),
      supabase
        .from("cleanup_checklist_items")
        .select("*")
        .eq("engagement_id", id)
        .order("sort_order")
        .returns<CleanupChecklistItem[]>(),
      supabase.from("staff").select("id, full_name, active").order("full_name"),
      supabase
        .from("time_entries")
        .select("id, entry_date, hours, note, staff_id, staff(full_name)")
        .eq("engagement_id", id)
        .gt("hours", 0)
        .order("entry_date", { ascending: false })
        .returns<HoursRow[]>(),
      supabase.from("timesheet_categories").select("id, name").in("name", ["Cleanup", "Admin"]).returns<{ id: string; name: string }[]>(),
    ]);

  const staffNames = new Map((staffList ?? []).map((s) => [s.id, s.full_name as string]));
  const activeStaff = (staffList ?? []).filter((s) => s.active).map((s) => ({ id: s.id, full_name: s.full_name }));
  const accountById = new Map((accounts ?? []).map((a) => [a.id, a]));

  const allItems = items ?? [];
  const doneCount = allItems.filter((i) => i.is_done).length;
  const blockedCount = allItems.filter((i) => i.is_blocked && !i.is_done).length;
  const pct = allItems.length === 0 ? 0 : Math.round((doneCount / allItems.length) * 100);

  const entries = hours ?? [];
  const totalHours = entries.reduce((sum, h) => sum + Number(h.hours), 0);
  const visibleEntries = showAllLog ? entries : entries.slice(0, LOG_PREVIEW);
  const seesAllHours = access.staff.role === "admin" || access.staff.role === "manager";
  const isAdminViewer = access.staff.role === "admin";
  const viewerId = access.staff.id;

  // Phases in numeric order ("1. Intake", "2. Opening Balances", ...); any
  // without a leading number keep the order their first step appears.
  const phaseNumber = (p: string) => Number(/^\s*(\d+)/.exec(p)?.[1] ?? Number.MAX_SAFE_INTEGER);
  const phases = Array.from(new Set(allItems.map((i) => i.phase))).sort((a, b) => phaseNumber(a) - phaseNumber(b));
  const basePath = `/cleanup-ops/${engagement.id}`;

  const isAdmin = access.staff.role === "admin";
  let billing: BillingRow | null = null;
  let fees: ExtraFeeRow[] = [];
  let defaultRatePct = 5;
  if (isAdmin) {
    const { ctx } = await loadFinanceContext(supabase);
    defaultRatePct = Math.round(ctx.defaultRate * 10000) / 100;
    const { data: b } = await supabase.from("cleanup_engagement_billing").select("*").eq("engagement_id", id).maybeSingle<BillingRow>();
    billing = b ?? null;
    const { data: f } = await supabase.from("cleanup_extra_fees").select("*").eq("engagement_id", id).order("created_at").returns<ExtraFeeRow[]>();
    fees = f ?? [];
  }

  return (
    <div className="space-y-4">
      <div className="text-sm text-slate-500">
        <Link href="/cleanup-ops" className="hover:text-slate-900">
          Cleanup Ops
        </Link>{" "}
        / {engagement.period_label}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            <Link href={`/clients/${engagement.clients.id}`} className="hover:text-slate-600">
              {engagement.clients.display_name}
            </Link>
            {" · "}
            {engagement.period_label}
          </h1>
          {engagement.scope_label && <p className="mt-0.5 text-sm text-slate-500">{engagement.scope_label}</p>}
          {!engagement.scope_label && (
            <p className="mt-0.5 text-sm text-slate-500">{engagementTitle(engagement)}</p>
          )}
        </div>
        <EngagementControls
          engagementId={engagement.id}
          status={engagement.status}
          assigneeId={engagement.assigned_staff_id}
          staffList={activeStaff}
          canAssign={access.staff.role === "admin"}
        />
      </div>

      {engagement.notes && (
        <p className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          {engagement.notes}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Progress">
          {pct}%
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
          </div>
        </StatCard>
        <StatCard label="Items done">
          {doneCount} <span className="text-sm font-normal text-slate-400">/ {allItems.length}</span>
        </StatCard>
        <StatCard label="Blocked">
          {blockedCount > 0 ? <span className="text-red-600">{blockedCount}</span> : "—"}
        </StatCard>
        <StatCard label={seesAllHours ? "Hours logged" : "Your hours"}>{totalHours.toFixed(2)} h</StatCard>
      </div>

      {isAdmin && (
        <details open={!billing} className="rounded-xl border border-slate-200 bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3">
            <span className="text-sm font-semibold text-slate-900">
              Billing &amp; commission <span className="ml-2 text-xs font-normal text-slate-400">admin only</span>
            </span>
            <span className="text-xs text-slate-400">{billing ? `${money2(Number(billing.net_fee))} net` : "Not set up yet"}</span>
          </summary>
          <BillingPanel
            engagementId={engagement.id}
            billing={billing}
            fees={fees}
            staff={activeStaff.map((m) => ({ id: m.id, name: m.full_name }))}
            defaultRatePct={defaultRatePct}
          />
        </details>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Log time on this year</h2>
        <p className="mt-0.5 text-xs text-slate-400">Also appears on your weekly timesheet — no need to enter it twice. Use the dropdown for admin time that isn&apos;t for this client.</p>
        <div className="mt-3">
          <HoursForm
            clientId={engagement.clients.id}
            categoryId={category?.find((c) => c.name === "Cleanup")?.id ?? null}
            adminCategoryId={category?.find((c) => c.name === "Admin")?.id ?? null}
            engagementId={engagement.id}
          />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Work log</h2>
            <p className="text-xs text-slate-400">
              {entries.length} {entries.length === 1 ? "entry" : "entries"}, newest first
              {!seesAllHours && " (yours)"}
            </p>
          </div>
          {entries.length > LOG_PREVIEW && (
            <Link
              href={showAllLog ? basePath : `${basePath}?log=all${showCompleted ? "&completed=1" : ""}`}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              {showAllLog ? "Show fewer" : `Show all ${entries.length}`}
            </Link>
          )}
        </div>
        <ul className="divide-y divide-slate-100">
          {visibleEntries.map((h) => (
            <li key={h.id} className="flex items-start gap-4 px-4 py-3 text-sm">
              <span className="w-24 shrink-0 text-xs text-slate-400">{formatDay(h.entry_date)}</span>
              <span className="w-14 shrink-0 font-mono text-xs text-slate-700">{Number(h.hours).toFixed(2)} h</span>
              <span className="w-20 shrink-0 text-xs text-slate-500">{h.staff?.full_name?.split(" ")[0]}</span>
              <span className="flex flex-1 text-slate-600">
                <EditNote entryId={h.id} engagementId={engagement.id} note={h.note} canEdit={isAdminViewer || h.staff_id === viewerId} />
              </span>
              <DeleteEntryButton entryId={h.id} engagementId={engagement.id} />
            </li>
          ))}
          {entries.length === 0 && <li className="px-4 py-6 text-sm text-slate-400">No hours logged yet.</li>}
        </ul>
      </div>

      {(
        <details open={(accounts ?? []).length === 0} className="rounded-xl border border-slate-200 bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3">
            <span>
              <span className="text-sm font-semibold text-slate-900">Accounts to work</span>
              <span className="ml-2 text-xs text-slate-400">
                {(accounts ?? []).length} on this year. Each one has its own intake, categorization and reconciliation steps below.
              </span>
            </span>
            <span className="text-xs text-slate-400">Show {(accounts ?? []).length}</span>
          </summary>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {(accounts ?? []).map((a) => (
              <li key={a.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span className="text-slate-900">{a.name}</span>
                <span className="text-xs text-slate-400">{ACCOUNT_KIND_LABEL[a.kind]}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-slate-100">
            <AddAccountForm engagementId={engagement.id} />
          </div>
        </details>
      )}

      <div className="flex items-center justify-end">
        <Link
          href={showCompleted ? (showAllLog ? `${basePath}?log=all` : basePath) : `${basePath}?completed=1${showAllLog ? "&log=all" : ""}`}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
        >
          {showCompleted ? "Hide completed" : `Show completed (${doneCount})`}
        </Link>
      </div>

      <div className="space-y-3">
        {phases.map((phase, index) => {
          const phaseItems = allItems.filter((i) => i.phase === phase);
          const done = phaseItems.filter((i) => i.is_done).length;
          const visible = showCompleted ? phaseItems : phaseItems.filter((i) => !i.is_done);
          return (
            <div key={phase} className="rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between px-5 py-3">
                <h2 className="text-sm font-semibold text-slate-900">{phaseHeading(phase, index)}</h2>
                <span className="text-xs text-slate-400">
                  {done}/{phaseItems.length} done
                  {done === phaseItems.length && " · nothing outstanding"}
                </span>
              </div>
              <ul className="divide-y divide-slate-100 border-t border-slate-100 px-5">
                {visible.map((item, idx) => (
                  <ChecklistRow
                    key={item.id}
                    prevId={visible[idx - 1]?.id ?? null}
                    nextId={visible[idx + 1]?.id ?? null}
                    item={item}
                    engagementId={engagement.id}
                    doneByName={item.done_by ? staffNames.get(item.done_by) ?? null : null}
                    accountName={item.account_id ? accountById.get(item.account_id)?.name ?? null : null}
                  />
                ))}
              </ul>
              <div className="border-t border-slate-100 px-5">
                <AddStepForm engagementId={engagement.id} phase={phase} />
              </div>
            </div>
          );
        })}
        {phases.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-500">
            No checklist steps on this engagement yet.
          </div>
        )}
      </div>

      {access.staff.role === "admin" && (
        <div className="pt-4">
          <DeleteEngagement
            engagementId={engagement.id}
            title={`${engagement.clients.display_name} · ${engagement.period_label}`}
            hoursCount={entries.length}
            hoursTotal={totalHours}
            stepCount={allItems.length}
          />
        </div>
      )}
    </div>
  );
}
