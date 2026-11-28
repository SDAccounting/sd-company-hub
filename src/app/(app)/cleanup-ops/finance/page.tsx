import Link from "next/link";
import { Fragment } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/cleanup";
import {
  balanceCollected,
  collected,
  commissionEarned,
  commissionPotential,
  commissionQuarter,
  depositCollected,
  extraCollected,
  extraEarned,
  extraPotential,
  money,
  money2,
  remaining,
  type BillingRow,
  type ExtraFeeRow,
} from "@/lib/cleanup-finance";
import { loadFinanceContext } from "@/lib/cleanup-finance-data";
import type { CleanupEngagement, EngagementStatus } from "@/lib/types";
import { CleanupNav } from "../cleanup-nav";

export const dynamic = "force-dynamic";

interface EngagementRow extends CleanupEngagement {
  clients: { display_name: string } | null;
  staff: { full_name: string } | null;
}

interface Progress {
  engagement_id: string;
  total: number;
  done: number;
}

const dayLabel = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;

function Card({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 font-mono text-xl font-semibold text-slate-900">{value}</div>
      <div className="mt-1 text-xs text-slate-400">{sub}</div>
    </div>
  );
}

export default async function CleanupFinancePage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/cleanup-ops");

  const supabase = await createClient();
  const { ctx } = await loadFinanceContext(supabase);

  const [{ data: engagements }, { data: billingRows }, { data: feeRows }, { data: progress }] = await Promise.all([
    supabase
      .from("cleanup_engagements")
      .select("*, clients(display_name), staff:assigned_staff_id(full_name)")
      .order("sort_order")
      .returns<EngagementRow[]>(),
    supabase.from("cleanup_engagement_billing").select("*").returns<BillingRow[]>(),
    supabase.from("cleanup_extra_fees").select("*").returns<ExtraFeeRow[]>(),
    supabase.from("cleanup_engagement_progress").select("engagement_id, total, done").returns<Progress[]>(),
  ]);

  const billingById = new Map((billingRows ?? []).map((b) => [b.engagement_id, b]));
  const feesByEngagement = new Map<string, ExtraFeeRow[]>();
  for (const f of feeRows ?? []) feesByEngagement.set(f.engagement_id, [...(feesByEngagement.get(f.engagement_id) ?? []), f]);
  const progressById = new Map((progress ?? []).map((p) => [p.engagement_id, p]));

  const rows = engagements ?? [];
  const billed = (billingRows ?? []).reduce((t, b) => t + Number(b.total_fee), 0);
  const tax = (billingRows ?? []).reduce((t, b) => t + Number(b.tax_carveout), 0);
  const net = (billingRows ?? []).reduce((t, b) => t + Number(b.net_fee), 0);
  const deposits = (billingRows ?? []).reduce((t, b) => t + depositCollected(b), 0);
  const balances = (billingRows ?? []).reduce((t, b) => t + balanceCollected(b), 0);
  const outstanding = (billingRows ?? []).reduce((t, b) => t + remaining(b), 0);
  const openYears = (billingRows ?? []).filter((b) => remaining(b) > 0.005).length;
  const yearsEarned = (billingRows ?? []).reduce((t, b) => t + commissionEarned(b, ctx), 0);

  const engagementName = new Map(
    rows.map((e) => [e.id, `${e.clients?.display_name ?? "Unknown client"} ${e.period_label}`]),
  );
  const unconfirmed = (billingRows ?? []).filter((b) => !b.carveout_confirmed && engagementName.has(b.engagement_id));

  const allFees = feeRows ?? [];
  const extrasNet = allFees.reduce((t, f) => t + Number(f.net_amount), 0);
  const extrasCollected = allFees.reduce((t, f) => t + extraCollected(f), 0);
  const extrasEarned = allFees.reduce((t, f) => t + extraEarned(f, billingById.get(f.engagement_id), ctx), 0);
  const extrasPotential = allFees.reduce((t, f) => t + extraPotential(f, billingById.get(f.engagement_id), ctx), 0);

  const earned = (billingRows ?? []).reduce((t, b) => t + commissionEarned(b, ctx), 0) + extrasEarned;
  const potential = (billingRows ?? []).reduce((t, b) => t + commissionPotential(b, ctx), 0) + extrasPotential;

  const byClient = new Map<string, EngagementRow[]>();
  for (const e of rows) {
    const name = e.clients?.display_name ?? "Unknown client";
    byClient.set(name, [...(byClient.get(name) ?? []), e]);
  }
  const clientNames = [...byClient.keys()].sort((a, b) => a.localeCompare(b));

  return (
    <div>
      <CleanupNav active="/cleanup-ops/finance" isAdmin />
      <h1 className="text-lg font-semibold text-slate-900">Cleanup finance</h1>
      <p className="mt-1 text-sm text-slate-500">
        One row per client per cleanup year. Commission crystallizes only when both the deposit and the balance are
        collected, credited to the quarter of the later payment.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Card label="Net commissionable" value={money(net)} sub={`${money(billed)} billed less ${money(tax)} tax`} />
        <Card label="Collected" value={money(deposits + balances)} sub={`${money(deposits)} deposits, ${money(balances)} balances`} />
        <Card label="Outstanding cleanup" value={money(outstanding)} sub={`across ${openYears} ${openYears === 1 ? "year" : "years"}`} />
        <Card label="Additional fees" value={money(extrasNet)} sub={`${money(extrasCollected)} collected, ${money(extrasNet - extrasCollected)} outstanding`} />
        <Card label="Commission earned" value={money2(earned)} sub={`fully collected years, incl. ${money2(extrasEarned)} on extras`} />
        <Card label="Commission potential" value={money2(potential)} sub={`if every year collects, incl. ${money2(extrasPotential)} on extras`} />
      </div>

      {unconfirmed.length > 0 && (
        <div className="mt-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-semibold">
            {unconfirmed.length} tax carve-out{unconfirmed.length > 1 ? "s" : ""} unconfirmed.
          </span>{" "}
          {unconfirmed.map((b) => engagementName.get(b.engagement_id)).join(", ")}. Commission is calculated on the net
          of an unconfirmed number, so confirm it before paying out.
        </div>
      )}

      <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Detail</h2>
          <p className="text-xs text-slate-400">Open an engagement to edit its fees, payment dates and commission.</p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-medium">Client / Year</th>
              <th className="px-3 py-3 font-medium">Engagement</th>
              <th className="px-3 py-3 font-medium">Assigned</th>
              <th className="px-3 py-3 font-medium">Status</th>
              <th className="px-3 py-3 font-medium">Checklist</th>
              <th className="px-3 py-3 text-right font-medium">Fee, less tax</th>
              <th className="px-3 py-3 text-right font-medium">Net cleanup</th>
              <th className="px-3 py-3 text-right font-medium">Extras</th>
              <th className="px-3 py-3 font-medium">Deposit</th>
              <th className="px-3 py-3 font-medium">Balance</th>
              <th className="px-3 py-3 text-right font-medium">Collected</th>
              <th className="px-3 py-3 text-right font-medium">Remaining</th>
              <th className="px-3 py-3 font-medium">Qtr</th>
              <th className="px-3 py-3 text-right font-medium">Commission</th>
            </tr>
          </thead>
          <tbody>
            {clientNames.map((name) => (
              <Fragment key={name}>
                {byClient.get(name)!.map((e, i) => {
                  const b = billingById.get(e.id);
                  const p = progressById.get(e.id);
                  const pct = p && p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
                  const extras = feesByEngagement.get(e.id) ?? [];
                  const extraTotal = extras.reduce((t, f) => t + Number(f.net_amount), 0);
                  const unpaid = b ? remaining(b) > 0.005 : false;
                  const earnedHere = b ? commissionEarned(b, ctx) : 0;
                  const q = commissionQuarter(b);
                  return (
                    <tr key={e.id} className={`border-slate-100 ${i === 0 ? "border-t-2 border-slate-200" : "border-t"}`}>
                      <td className="px-4 py-3 align-top">
                        {i === 0 && <div className="font-semibold text-slate-900">{name}</div>}
                        <Link href={`/cleanup-ops/${e.id}`} className="font-mono text-xs text-slate-600 hover:text-slate-900">
                          {e.period_label}
                        </Link>
                      </td>
                      <td className="max-w-52 px-3 py-3 align-top text-xs text-slate-600">
                        {e.scope_label}
                        {b && Number(b.excluded_setup_fees) > 0 && (
                          <div>
                            <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                              +{money(Number(b.excluded_setup_fees))} setup excluded
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top text-slate-600">{e.staff?.full_name ?? "—"}</td>
                      <td className="px-3 py-3 align-top">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[e.status as EngagementStatus]}`}>
                          {STATUS_LABEL[e.status as EngagementStatus]}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-top">
                        {p ? (
                          <div className="w-24">
                            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                            </div>
                            <div className="mt-1 text-xs text-slate-400">
                              {p.done}/{p.total}
                            </div>
                          </div>
                        ) : (
                          "—"
                        )}
                      </td>
                      {b ? (
                        <>
                          <td className="px-3 py-3 text-right align-top font-mono">
                            {money(Number(b.total_fee))}
                            <div className="text-xs text-slate-400">
                              {Number(b.tax_carveout) > 0 ? `less ${money(Number(b.tax_carveout))} tax` : "no tax carve-out"}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right align-top font-mono font-semibold">{money(Number(b.net_fee))}</td>
                          <td className="px-3 py-3 text-right align-top font-mono text-slate-500">{extraTotal ? money(extraTotal) : "—"}</td>
                          <td className="px-3 py-3 align-top font-mono text-xs">
                            {b.deposit_paid_on ? (
                              <>
                                <div>{dayLabel(b.deposit_paid_on)}</div>
                                <div className="text-slate-400">{money(depositCollected(b))}</div>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-3 py-3 align-top font-mono text-xs">
                            {b.balance_paid_on ? (
                              <>
                                <div>{dayLabel(b.balance_paid_on)}</div>
                                <div className="text-slate-400">{money(balanceCollected(b))}</div>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-3 py-3 text-right align-top font-mono">{collected(b) ? money(collected(b)) : "–"}</td>
                          <td className={`px-3 py-3 text-right align-top font-mono ${unpaid ? "text-red-600" : "text-emerald-600"}`}>
                            {unpaid ? money(remaining(b)) : "paid"}
                          </td>
                          <td className="px-3 py-3 align-top font-mono text-xs text-slate-500">{q ?? "–"}</td>
                          <td className="px-3 py-3 text-right align-top font-mono">
                            {earnedHere > 0 ? (
                              <span className="font-semibold">{money2(earnedHere)}</span>
                            ) : (
                              <span className="text-slate-300">{money2(commissionPotential(b, ctx))} pot.</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <td colSpan={9} className="px-3 py-3 align-top text-xs text-slate-400">
                          No billing set up yet —{" "}
                          <Link href={`/cleanup-ops/${e.id}`} className="underline hover:text-slate-700">
                            add fees
                          </Link>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
            {clientNames.length === 0 && (
              <tr>
                <td colSpan={14} className="px-4 py-6 text-sm text-slate-500">
                  No engagements yet.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50 text-sm font-semibold text-slate-900">
              <td colSpan={5} className="px-4 py-2">
                Totals, {(billingRows ?? []).length} engagement years
              </td>
              <td className="px-3 py-2 text-right font-mono">
                {money(billed)}
                <div className="text-xs font-normal text-slate-500">less {money(tax)} tax</div>
              </td>
              <td className="px-3 py-2 text-right font-mono">{money(net)}</td>
              <td className="px-3 py-2 text-right font-mono">{extrasNet ? money(extrasNet) : "—"}</td>
              <td className="px-3 py-2 font-mono text-xs">{money(deposits)}</td>
              <td className="px-3 py-2 font-mono text-xs">{money(balances)}</td>
              <td className="px-3 py-2 text-right font-mono">{money(deposits + balances)}</td>
              <td className="px-3 py-2 text-right font-mono">{money(outstanding)}</td>
              <td />
              <td className="px-3 py-2 text-right font-mono">{money2(yearsEarned)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
