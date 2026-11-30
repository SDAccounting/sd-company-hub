import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { money, money2, type BillingRow, type ExtraFeeRow } from "@/lib/cleanup-finance";
import { FLAG_LABEL, FLAG_STYLE, pctText, pricingForYear, ratesByStaff, settingsFrom, type CostRate } from "@/lib/cleanup-pricing";
import { CleanupNav } from "../cleanup-nav";
import { QuoteEstimator, type QuoteBenchmarks } from "./quote-estimator";

export const dynamic = "force-dynamic";

interface EngagementRow {
  id: string;
  period_label: string;
  work_started_on: string | null;
  work_completed_on: string | null;
  clients: { display_name: string } | null;
}

interface TimeRow {
  engagement_id: string;
  staff_id: string;
  entry_date: string;
  hours: number;
}

function quantile(sorted: number[], q: number) {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const fmtHours = (n: number) => n.toFixed(1).replace(/\.0$/, "");

function daysBetween(a: string | null, b: string | null) {
  if (!a || !b) return null;
  const d = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000);
  return d >= 0 ? d : null;
}

export default async function CleanupHistoryPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/cleanup-ops");
  const { year: yearFilter = "" } = await searchParams;

  const supabase = await createClient();

  const { data: engagements } = await supabase
    .from("cleanup_engagements")
    .select("id, period_label, work_started_on, work_completed_on, clients(display_name)")
    .eq("status", "complete")
    .returns<EngagementRow[]>();
  const done = engagements ?? [];
  const ids = done.map((e) => e.id);

  const entries: TimeRow[] = [];
  if (ids.length > 0) {
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase
        .from("time_entries")
        .select("engagement_id, staff_id, entry_date, hours")
        .in("engagement_id", ids)
        .gt("hours", 0)
        .range(from, from + 999)
        .returns<TimeRow[]>();
      entries.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
  }

  const [{ data: billing }, { data: fees }, { data: rates }, { data: settingsRows }, { data: accounts }] = await Promise.all([
    supabase.from("cleanup_engagement_billing").select("*").returns<BillingRow[]>(),
    supabase.from("cleanup_extra_fees").select("*").returns<ExtraFeeRow[]>(),
    supabase.from("cleanup_staff_cost_rates").select("staff_id, hourly_cost, effective_from").returns<CostRate[]>(),
    supabase.from("cleanup_settings").select("key, value").returns<{ key: string; value: unknown }[]>(),
    ids.length > 0
      ? supabase.from("cleanup_engagement_accounts").select("engagement_id").in("engagement_id", ids).returns<{ engagement_id: string }[]>()
      : Promise.resolve({ data: [] as { engagement_id: string }[] }),
  ]);

  const s = settingsFrom(settingsRows);
  const byStaff = ratesByStaff(rates ?? []);
  const billingById = new Map((billing ?? []).map((b) => [b.engagement_id, b]));
  const entriesBy = new Map<string, TimeRow[]>();
  for (const e of entries) entriesBy.set(e.engagement_id, [...(entriesBy.get(e.engagement_id) ?? []), e]);
  const extrasBy = new Map<string, number>();
  for (const f of fees ?? []) extrasBy.set(f.engagement_id, (extrasBy.get(f.engagement_id) ?? 0) + Number(f.net_amount));
  const accountCount = new Map<string, number>();
  for (const a of accounts ?? []) accountCount.set(a.engagement_id, (accountCount.get(a.engagement_id) ?? 0) + 1);

  const all = done
    .map((e) => {
      const b = billingById.get(e.id);
      const p = pricingForYear(e.id, Number(b?.net_fee ?? 0), extrasBy.get(e.id) ?? 0, entriesBy.get(e.id) ?? [], byStaff, s);
      return {
        e,
        p,
        hasFee: !!b,
        accounts: accountCount.get(e.id) ?? 0,
        days: daysBetween(e.work_started_on, e.work_completed_on),
        completedYear: e.work_completed_on?.slice(0, 4) ?? "",
      };
    })
    .sort((a, b) => (b.e.work_completed_on ?? "").localeCompare(a.e.work_completed_on ?? ""));

  const years = [...new Set(all.map((r) => r.completedYear).filter(Boolean))].sort().reverse();
  const rows = yearFilter ? all.filter((r) => r.completedYear === yearFilter) : all;

  // Profitability only means something where there is a fee and logged hours.
  const costed = rows.filter((r) => r.hasFee && r.p.totalHours > 0);
  const revenue = rows.reduce((t, r) => t + r.p.revenue, 0);
  const costedRevenue = costed.reduce((t, r) => t + r.p.revenue, 0);
  const costedLabour = costed.reduce((t, r) => t + (r.p.labourCost ?? 0), 0);
  const costedHours = costed.reduce((t, r) => t + r.p.totalHours, 0);
  const margin = costedRevenue > 0 ? (costedRevenue - costedLabour) / costedRevenue : null;

  // Benchmarks for the pricing model use every completed year, not the filter.
  const usable = all.filter((r) => r.hasFee && r.p.totalHours > 0 && r.accounts > 0);
  const hpa = usable.map((r) => r.p.totalHours / r.accounts).sort((a, b) => a - b);
  const usableHours = usable.reduce((t, r) => t + r.p.totalHours, 0);
  const usableLabour = usable.reduce((t, r) => t + (r.p.labourCost ?? 0), 0);
  const bench: QuoteBenchmarks | null =
    usable.length >= 3 && usableHours > 0
      ? {
          hpaLow: quantile(hpa, 0.25),
          hpaMid: quantile(hpa, 0.5),
          hpaHigh: quantile(hpa, 0.75),
          costRate: usableLabour / usableHours,
          target: s.target,
          floor: s.floor,
          sampleYears: usable.length,
        }
      : null;

  const card = "rounded-xl border border-slate-200 bg-white p-4";

  return (
    <div className="space-y-5">
      <div>
        <CleanupNav active="/cleanup-ops/history" isAdmin />
        <h1 className="text-lg font-semibold text-slate-900">History</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Every completed cleanup year, with what it earned, what the labour cost and what was left. A year moves here
          when you mark it Complete. The estimator at the bottom learns from these.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Completed years</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{rows.length}</div>
          <div className="mt-1 text-xs text-slate-400">{costed.length} with a fee and hours</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Revenue</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{money(revenue)}</div>
          <div className="mt-1 text-xs text-slate-400">fees plus additional fees</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Labour cost</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{money(costedLabour)}</div>
          <div className="mt-1 text-xs text-slate-400">{fmtHours(costedHours)} hours</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Profit after labour</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{money(costedRevenue - costedLabour)}</div>
          <div className="mt-1 text-xs text-slate-400">on years with hours</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Margin</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{pctText(margin)}</div>
          <div className="mt-1 text-xs text-slate-400">
            target {pctText(s.target)}
            {costedHours > 0 && <> · ${(costedRevenue / costedHours).toFixed(0)}/hr</>}
          </div>
        </div>
      </div>

      {years.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-xs text-slate-400">Completed in</span>
          <Link
            href="/cleanup-ops/history"
            className={`rounded-full px-3 py-1 text-xs font-medium ${!yearFilter ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
          >
            All
          </Link>
          {years.map((y) => (
            <Link
              key={y}
              href={`/cleanup-ops/history?year=${y}`}
              className={`rounded-full px-3 py-1 text-xs font-medium ${yearFilter === y ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {y}
            </Link>
          ))}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Completed years</h2>
          <p className="text-xs text-slate-400">newest first</p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-2 font-medium">Client</th>
              <th className="px-3 py-2 font-medium">Year</th>
              <th className="px-3 py-2 font-medium">Completed</th>
              <th className="px-3 py-2 text-right font-medium">Days</th>
              <th className="px-3 py-2 text-right font-medium">Accounts</th>
              <th className="px-3 py-2 text-right font-medium">Revenue</th>
              <th className="px-3 py-2 text-right font-medium">Hours</th>
              <th className="px-3 py-2 text-right font-medium">Labour</th>
              <th className="px-3 py-2 text-right font-medium">Profit</th>
              <th className="px-3 py-2 text-right font-medium">Margin</th>
              <th className="px-3 py-2 text-right font-medium">Per hour</th>
              <th className="px-3 py-2 font-medium">Read</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={12} className="px-4 py-6 text-center text-slate-400">
                  No completed years yet. Set a year&apos;s status to Complete and it will appear here.
                </td>
              </tr>
            )}
            {rows.map(({ e, p, hasFee, accounts: n, days }) => (
              <tr key={e.id}>
                <td className="px-4 py-2 font-medium text-slate-900">{e.clients?.display_name}</td>
                <td className="px-3 py-2 font-mono text-xs">{e.period_label}</td>
                <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{e.work_completed_on ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono text-xs text-slate-500">{days ?? "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{n || "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{hasFee ? money(p.revenue) : "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{p.totalHours > 0 ? fmtHours(p.totalHours) : "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{p.labourCost !== null ? money2(p.labourCost) : "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{hasFee && p.grossMargin !== null ? money(p.grossMargin) : "—"}</td>
                <td className="px-3 py-2 text-right font-mono font-semibold">{hasFee ? pctText(p.marginPct) : "—"}</td>
                <td className="px-3 py-2 text-right font-mono text-slate-500">
                  {hasFee && p.effectiveHourlyRate ? `$${p.effectiveHourlyRate.toFixed(0)}` : "—"}
                </td>
                <td className="px-3 py-2">
                  {hasFee ? (
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${FLAG_STYLE[p.flag]}`}>{FLAG_LABEL[p.flag]}</span>
                  ) : (
                    <span className="text-xs text-slate-400">No fee set</span>
                  )}{" "}
                  <Link href={`/cleanup-ops/${e.id}`} className="text-[11px] text-slate-400 underline hover:text-slate-700">
                    open
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {bench ? (
        <QuoteEstimator b={bench} />
      ) : (
        <div className={`${card} text-sm text-slate-500`}>
          The pricing estimator switches on once at least 3 completed years have a fee, hours and accounts on file
          ({usable.length} so far).
        </div>
      )}
    </div>
  );
}
