import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { STATUS_LABEL } from "@/lib/cleanup";
import { money, money2, type BillingRow, type ExtraFeeRow } from "@/lib/cleanup-finance";
import {
  FLAG_LABEL,
  FLAG_STYLE,
  pctText,
  pricingForYear,
  ratesByStaff,
  settingsFrom,
  type CostRate,
} from "@/lib/cleanup-pricing";
import type { EngagementStatus } from "@/lib/types";
import { CleanupNav } from "../cleanup-nav";
import { MarginSettingsForm } from "./margin-settings-form";

export const dynamic = "force-dynamic";

interface EngagementRow {
  id: string;
  period_label: string;
  status: EngagementStatus;
  clients: { display_name: string } | null;
}

interface TimeRow {
  engagement_id: string;
  staff_id: string;
  entry_date: string;
  hours: number;
}

export default async function PricingPage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/cleanup-ops");

  const supabase = await createClient();

  // All cleanup hours (past the 1,000-row API page size if it ever gets there).
  const entries: TimeRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase
      .from("time_entries")
      .select("engagement_id, staff_id, entry_date, hours")
      .not("engagement_id", "is", null)
      .gt("hours", 0)
      .range(from, from + 999)
      .returns<TimeRow[]>();
    entries.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }

  const [{ data: engagements }, { data: billing }, { data: fees }, { data: rates }, { data: settingsRows }] =
    await Promise.all([
      supabase
        .from("cleanup_engagements")
        .select("id, period_label, status, clients(display_name)")
        .returns<EngagementRow[]>(),
      supabase.from("cleanup_engagement_billing").select("*").returns<BillingRow[]>(),
      supabase.from("cleanup_extra_fees").select("*").returns<ExtraFeeRow[]>(),
      supabase.from("cleanup_staff_cost_rates").select("staff_id, hourly_cost, effective_from").returns<CostRate[]>(),
      supabase.from("cleanup_settings").select("key, value").returns<{ key: string; value: unknown }[]>(),
    ]);

  const s = settingsFrom(settingsRows);
  const byStaff = ratesByStaff(rates ?? []);
  const engById = new Map((engagements ?? []).map((e) => [e.id, e]));
  const entriesByEngagement = new Map<string, TimeRow[]>();
  for (const e of entries) entriesByEngagement.set(e.engagement_id, [...(entriesByEngagement.get(e.engagement_id) ?? []), e]);
  const extrasByEngagement = new Map<string, number>();
  for (const f of fees ?? []) extrasByEngagement.set(f.engagement_id, (extrasByEngagement.get(f.engagement_id) ?? 0) + Number(f.net_amount));

  const rows = (billing ?? [])
    .filter((b) => engById.has(b.engagement_id))
    .map((b) => ({
      e: engById.get(b.engagement_id)!,
      p: pricingForYear(
        b.engagement_id,
        Number(b.net_fee),
        extrasByEngagement.get(b.engagement_id) ?? 0,
        entriesByEngagement.get(b.engagement_id) ?? [],
        byStaff,
        s,
      ),
    }))
    .sort((a, b) => (a.p.marginPct ?? Infinity) - (b.p.marginPct ?? Infinity));

  const withHours = rows.filter((r) => r.p.totalHours > 0);
  const totalHours = withHours.reduce((t, r) => t + r.p.totalHours, 0);
  const totalRevenue = withHours.reduce((t, r) => t + r.p.revenue, 0);
  const totalCost = withHours.reduce((t, r) => t + (r.p.labourCost ?? 0), 0);
  const blendedMargin = totalRevenue > 0 ? (totalRevenue - totalCost) / totalRevenue : null;
  const blendedRate = totalHours > 0 ? totalRevenue / totalHours : null;
  const belowTarget = withHours.filter((r) => r.p.flag === "thin" || r.p.flag === "underpriced").length;
  const onFallback = withHours.filter((r) => r.p.entriesOnDefaultRate > 0).length;

  const byClient = [
    ...withHours.reduce((map, r) => {
      const name = r.e.clients?.display_name ?? "Client";
      const cur = map.get(name) ?? { rev: 0, cost: 0, hrs: 0, years: 0 };
      cur.rev += r.p.revenue;
      cur.cost += r.p.labourCost ?? 0;
      cur.hrs += r.p.totalHours;
      cur.years += 1;
      map.set(name, cur);
      return map;
    }, new Map<string, { rev: number; cost: number; hrs: number; years: number }>()),
  ]
    .map(([client, v]) => ({ client, ...v, margin: v.rev > 0 ? (v.rev - v.cost) / v.rev : 0, rate: v.hrs > 0 ? v.rev / v.hrs : 0 }))
    .sort((a, b) => a.margin - b.margin);

  const bar = (margin: number) =>
    margin >= s.target ? "bg-emerald-500" : margin >= s.floor ? "bg-amber-500" : "bg-red-500";
  const barWidth = (margin: number) => `${Math.max(2, Math.min(100, (margin / Math.max(s.target, 0.01)) * 100))}%`;
  const card = "rounded-xl border border-slate-200 bg-white p-4";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <CleanupNav active="/cleanup-ops/pricing" isAdmin />
          <h1 className="text-lg font-semibold text-slate-900">Pricing</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Margin on each cleanup year: the fee (plus any additional fees) less the labour that went into it, at each
            person&apos;s hourly cost on the day they worked. Only years with hours logged can answer the question.
          </p>
        </div>
        <MarginSettingsForm
          targetPct={Math.round(s.target * 100)}
          floorPct={Math.round(s.floor * 100)}
          overheadPct={Math.round(s.uplift * 100)}
          fallbackCost={s.defaultCost}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Blended margin</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{pctText(blendedMargin)}</div>
          <div className="mt-1 text-xs text-slate-400">
            target {pctText(s.target)}, floor {pctText(s.floor)}
          </div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Fees vs labour</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{money(totalRevenue - totalCost)}</div>
          <div className="mt-1 text-xs text-slate-400">
            {money(totalRevenue)} less {money(totalCost)} labour
          </div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Blended rate</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{blendedRate ? `$${blendedRate.toFixed(2)}` : "—"}</div>
          <div className="mt-1 text-xs text-slate-400">fee per hour worked</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Years with hours</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">
            {withHours.length} <span className="text-sm font-normal text-slate-400">/ {rows.length}</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">{totalHours.toFixed(1)} hours logged</div>
        </div>
        <div className={card}>
          <div className="text-xs uppercase tracking-wide text-slate-400">Below target</div>
          <div className="mt-1 text-xl font-semibold text-slate-900">{belowTarget || "—"}</div>
          <div className="mt-1 text-xs text-slate-400">thin or underpriced</div>
        </div>
      </div>

      {onFallback > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-semibold">
            {onFallback} year{onFallback > 1 ? "s" : ""} costed partly at the ${s.defaultCost.toFixed(2)} fallback rate.
          </span>{" "}
          Someone logged hours without an hourly cost on file for them, so those margins are estimates. Add their rate
          under Settings → Cleanup finance and the numbers correct themselves.
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="flex items-baseline justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Per cleanup year</h2>
          <span className="text-xs text-slate-400">worst margin first</span>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-2 font-medium">Client</th>
              <th className="px-3 py-2 font-medium">Year</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Fee</th>
              <th className="px-3 py-2 text-right font-medium">Hours</th>
              <th className="px-3 py-2 text-right font-medium">Labour cost</th>
              <th className="px-3 py-2 text-right font-medium">Margin $</th>
              <th className="px-3 py-2 text-right font-medium">Margin %</th>
              <th className="w-36 px-3 py-2 font-medium">vs target</th>
              <th className="px-3 py-2 text-right font-medium">Hours budget</th>
              <th className="px-3 py-2 text-right font-medium">Fee per hour</th>
              <th className="px-3 py-2 font-medium">Read</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(({ e, p }) => (
              <tr key={p.engagementId}>
                <td className="px-4 py-2 font-medium text-slate-900">{e.clients?.display_name}</td>
                <td className="px-3 py-2 font-mono text-xs">{e.period_label}</td>
                <td className="px-3 py-2 text-xs text-slate-600">{STATUS_LABEL[e.status]}</td>
                <td className="px-3 py-2 text-right font-mono">{money(p.revenue)}</td>
                <td className="px-3 py-2 text-right font-mono">{p.totalHours > 0 ? p.totalHours.toFixed(2).replace(/\.00$/, "") : "—"}</td>
                <td className="px-3 py-2 text-right font-mono">
                  {p.labourCost !== null ? money2(p.labourCost) : "—"}
                  {p.entriesOnDefaultRate > 0 && <span className="ml-1 text-amber-600" title="Some hours costed at the fallback rate">⚠</span>}
                </td>
                <td className="px-3 py-2 text-right font-mono">{p.grossMargin !== null ? money(p.grossMargin) : "—"}</td>
                <td className="px-3 py-2 text-right font-mono font-semibold">{pctText(p.marginPct)}</td>
                <td className="px-3 py-2">
                  {p.marginPct !== null ? (
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full ${bar(p.marginPct)}`} style={{ width: barWidth(p.marginPct) }} />
                    </div>
                  ) : (
                    <span className="text-xs text-slate-300">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right font-mono text-slate-500">
                  {p.hoursBudgetAtTarget ? (
                    <>
                      {p.hoursBudgetAtTarget.toFixed(1)} h
                      {p.totalHours > 0 && (
                        <div className={`text-[11px] ${p.totalHours > p.hoursBudgetAtTarget ? "text-red-600" : "text-emerald-600"}`}>
                          {p.totalHours > p.hoursBudgetAtTarget ? "over by " : "left "}
                          {Math.abs(p.hoursBudgetAtTarget - p.totalHours).toFixed(1)} h
                        </div>
                      )}
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-3 py-2 text-right font-mono text-slate-500">{p.effectiveHourlyRate ? `$${p.effectiveHourlyRate.toFixed(2)}` : "—"}</td>
                <td className="px-3 py-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${FLAG_STYLE[p.flag]}`}>{FLAG_LABEL[p.flag]}</span>{" "}
                  <Link href={`/cleanup-ops/${p.engagementId}`} className="text-[11px] text-slate-400 underline hover:text-slate-700">
                    open
                  </Link>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={12} className="px-4 py-6 text-center text-slate-400">
                  No engagements with billing yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {byClient.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <div className="flex items-baseline justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">By client</h2>
            <span className="text-xs text-slate-400">only years with hours, worst margin first</span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                <th className="px-4 py-2 font-medium">Client</th>
                <th className="px-3 py-2 text-right font-medium">Years</th>
                <th className="px-3 py-2 text-right font-medium">Fees</th>
                <th className="px-3 py-2 text-right font-medium">Labour</th>
                <th className="px-3 py-2 text-right font-medium">Margin $</th>
                <th className="px-3 py-2 text-right font-medium">Margin %</th>
                <th className="px-3 py-2 text-right font-medium">Fee per hour</th>
                <th className="w-44 px-3 py-2 font-medium">vs target</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {byClient.map((c) => (
                <tr key={c.client}>
                  <td className="px-4 py-2 font-medium text-slate-900">{c.client}</td>
                  <td className="px-3 py-2 text-right font-mono">{c.years}</td>
                  <td className="px-3 py-2 text-right font-mono">{money(c.rev)}</td>
                  <td className="px-3 py-2 text-right font-mono">{money(c.cost)}</td>
                  <td className="px-3 py-2 text-right font-mono">{money(c.rev - c.cost)}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">{pctText(c.margin)}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-500">${c.rate.toFixed(2)}</td>
                  <td className="px-3 py-2">
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full ${bar(c.margin)}`} style={{ width: barWidth(c.margin) }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <span className="font-semibold text-slate-800">What this margin does and does not cover:</span>{" "}
        {s.uplift > 0
          ? `labour is loaded by ${(s.uplift * 100).toFixed(0)}% over the wage rates on file, so these margins approximate burdened cost. Software and any unlogged review or admin time still sit outside them.`
          : `it is fee less bare wages. No overhead loading is applied, so software, review time, admin time and your own hours are not in these numbers unless someone logs those hours against the year. At a $${s.defaultCost.toFixed(0)} wage rate a ${(s.target * 100).toFixed(0)}% margin is cleared by billing roughly $${(s.defaultCost / (1 - s.target)).toFixed(0)} an hour, which is a lower bar than it sounds. Raise the target, or set an overhead percentage above, to make this a real test.`}
      </div>
    </div>
  );
}
