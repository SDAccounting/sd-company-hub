import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess, canAccess } from "@/lib/access";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  commissionEarned,
  commissionPotential,
  commissionQuarter,
  rateFor,
  extraEarned,
  extraPotential,
  money,
  money2,
  payableIn,
  quarterOf,
  type BillingRow,
  type ExtraFeeRow,
} from "@/lib/cleanup-finance";
import { loadFinanceContext } from "@/lib/cleanup-finance-data";
import { CleanupNav } from "../cleanup-nav";
import { PayoutForm } from "./payout-form";
import { DeletePayoutButton } from "./delete-payout-button";

export const dynamic = "force-dynamic";

interface Payout {
  id: string;
  staff_id: string;
  paid_on: string;
  quarter_covered: string;
  amount: number;
  method_note: string | null;
}

function Card({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 font-mono text-xl font-semibold text-slate-900">{value}</div>
    </div>
  );
}

export default async function CommissionPage() {
  const access = await getStaffAccess();
  if (!access.staff) redirect("/");
  const isAdmin = access.staff.role === "admin";
  const me = access.staff.id;

  // A commission earner can read her OWN commission (never the fees behind it),
  // so for her the data is read with the service role and cut down to her rows
  // right here. Admins read everything through their own session as usual.
  const userClient = await createClient();
  let supabase = userClient;
  if (!isAdmin) {
    const admin = createAdminClient();
    const { data: sf } = await admin
      .from("cleanup_staff_finance")
      .select("earns_commission")
      .eq("staff_id", me)
      .maybeSingle<{ earns_commission: boolean }>();
    if (!sf?.earns_commission || !canAccess(access, "cleanup_ops")) redirect("/cleanup-ops");
    supabase = admin as unknown as typeof userClient;
  }
  const { ctx, staffFinance } = await loadFinanceContext(supabase);

  const [{ data: billingRows }, { data: feeRows }, { data: engagements }, { data: payouts }, { data: staff }] =
    await Promise.all([
      supabase.from("cleanup_engagement_billing").select("*").returns<BillingRow[]>(),
      supabase.from("cleanup_extra_fees").select("*").returns<ExtraFeeRow[]>(),
      supabase
        .from("cleanup_engagements")
        .select("id, period_label, work_completed_on, clients(display_name)")
        .returns<{ id: string; period_label: string; work_completed_on: string | null; clients: { display_name: string } | null }[]>(),
      supabase
        .from("cleanup_commission_payouts")
        .select("*")
        .order("paid_on", { ascending: false })
        .returns<Payout[]>(),
      supabase.from("staff").select("id, full_name").order("full_name").returns<{ id: string; full_name: string }[]>(),
    ]);

  const billing = isAdmin ? (billingRows ?? []) : (billingRows ?? []).filter((b) => b.commission_staff_id === me);
  const myEngagementIds = new Set(billing.map((b) => b.engagement_id));
  const fees = isAdmin ? (feeRows ?? []) : (feeRows ?? []).filter((f) => myEngagementIds.has(f.engagement_id));
  const payoutRows = isAdmin ? (payouts ?? []) : (payouts ?? []).filter((p) => p.staff_id === me);

  const clientOf = new Map((engagements ?? []).map((e) => [e.id, e.clients?.display_name ?? "Unknown client"]));
  const billingById = new Map(billing.map((b) => [b.engagement_id, b]));
  const staffName = new Map((staff ?? []).map((s) => [s.id, s.full_name]));

  const engById = new Map((engagements ?? []).map((e) => [e.id, e]));
  const lines: {
    quarter: string;
    client: string;
    label: string;
    net: number;
    rate: number;
    commission: number;
    deposit: string | null;
    balance: string | null;
    workCompleted: string | null;
  }[] = [];
  const byQuarter = new Map<string, { earned: number; years: number }>();
  const byClient = new Map<string, { net: number; potential: number; earned: number }>();

  for (const b of billing) {
    const client = clientOf.get(b.engagement_id) ?? "Unknown client";
    const row = byClient.get(client) ?? { net: 0, potential: 0, earned: 0 };
    const earned = commissionEarned(b, ctx);
    row.net += Number(b.net_fee);
    row.potential += commissionPotential(b, ctx);
    row.earned += earned;
    byClient.set(client, row);

    const q = commissionQuarter(b);
    if (q && earned > 0 && b.commission_staff_id) {
      lines.push({
        quarter: q,
        client,
        label: engById.get(b.engagement_id)?.period_label ?? "",
        net: Number(b.net_fee),
        rate: rateFor(ctx, b.commission_staff_id, b.commission_rate),
        commission: earned,
        deposit: b.deposit_paid_on,
        balance: b.balance_paid_on,
        workCompleted: engById.get(b.engagement_id)?.work_completed_on ?? null,
      });
      const qr = byQuarter.get(q) ?? { earned: 0, years: 0 };
      qr.earned += earned;
      qr.years += 1;
      byQuarter.set(q, qr);
    }
  }
  for (const f of fees) {
    const b = billingById.get(f.engagement_id);
    const client = clientOf.get(f.engagement_id) ?? "Unknown client";
    const row = byClient.get(client) ?? { net: 0, potential: 0, earned: 0 };
    row.potential += extraPotential(f, b, ctx);
    const earned = extraEarned(f, b, ctx);
    row.earned += earned;
    byClient.set(client, row);
    if (earned > 0 && f.paid_on) {
      lines.push({
        quarter: quarterOf(f.paid_on),
        client,
        label: f.description,
        net: Number(f.net_amount),
        rate: rateFor(ctx, b?.commission_staff_id ?? null, f.commission_rate ?? b?.commission_rate ?? null),
        commission: earned,
        deposit: f.paid_on,
        balance: null,
        workCompleted: null,
      });
      const q = quarterOf(f.paid_on);
      const qr = byQuarter.get(q) ?? { earned: 0, years: 0 };
      qr.earned += earned;
      byQuarter.set(q, qr);
    }
  }

  const paidByQuarter = new Map<string, number>();
  for (const p of payoutRows) {
    paidByQuarter.set(p.quarter_covered, (paidByQuarter.get(p.quarter_covered) ?? 0) + Number(p.amount));
  }

  const thisYear = new Date().getUTCFullYear();
  const quarters = new Set<string>();
  for (const y of [thisYear, thisYear + 1]) for (const q of [1, 2, 3, 4]) quarters.add(`${y}-Q${q}`);
  for (const q of [...byQuarter.keys(), ...paidByQuarter.keys()]) quarters.add(q);
  const quarterList = [...quarters].sort();

  const totalEarned = [...byQuarter.values()].reduce((t, q) => t + q.earned, 0);
  const totalPaid = payoutRows.reduce((t, p) => t + Number(p.amount), 0);
  const totalPotential = [...byClient.values()].reduce((t, c) => t + c.potential, 0);
  const totalPotentialCard =
    billing.filter((b) => b.commission_staff_id).reduce((t, b) => t + commissionPotential(b, ctx), 0) +
    fees.reduce((t, f) => t + extraPotential(f, billingById.get(f.engagement_id), ctx), 0);
  const clientList = [...byClient.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  const earners = staffFinance.filter((s) => s.earns_commission).map((s) => s.staff_id);
  const payoutStaff = (earners.length ? earners : (staff ?? []).map((s) => s.id)).map((id) => ({
    id,
    name: staffName.get(id) ?? "Unknown",
  }));

  return (
    <div className="space-y-6">
      <div>
        <CleanupNav active="/cleanup-ops/commission" isAdmin={isAdmin} isEarner />
        <h1 className="text-lg font-semibold text-slate-900">{isAdmin ? "Commission" : "My commission"}</h1>
        <p className="mt-1 text-sm text-slate-500">
          Commission crystallizes only once both the deposit and the balance on a cleanup year are collected, and is
          credited to the calendar quarter of the later payment. A year with only a deposit paid shows nothing here,
          because it isn&apos;t owed yet.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card label="Earned to date" value={money2(totalEarned)} />
        <Card label="Paid out" value={money2(totalPaid)} />
        <Card label="Accrued and owed" value={money2(totalEarned - totalPaid)} />
        <Card label="Potential if all collects" value={money2(totalPotentialCard)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <div className="flex items-baseline justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">By completion quarter</h2>
            <span className="text-xs text-slate-400">each quarter is paid the month after it closes</span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                <th className="px-4 py-2 font-medium">Quarter</th>
                <th className="px-3 py-2 text-right font-medium">Earned</th>
                <th className="px-3 py-2 text-right font-medium">Years</th>
                <th className="px-3 py-2 text-right font-medium">Paid</th>
                <th className="px-3 py-2 text-right font-medium">Outstanding</th>
                <th className="px-3 py-2 font-medium">Payable in</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {quarterList.map((q) => {
                const e = byQuarter.get(q);
                const paid = paidByQuarter.get(q) ?? 0;
                const outstanding = (e?.earned ?? 0) - paid;
                return (
                  <tr key={q}>
                    <td className="px-4 py-2 font-mono text-xs">{q}</td>
                    <td className="px-3 py-2 text-right font-mono">{e ? money2(e.earned) : "–"}</td>
                    <td className="px-3 py-2 text-right font-mono">{e?.years || "–"}</td>
                    <td className="px-3 py-2 text-right font-mono">{paid ? money2(paid) : "–"}</td>
                    <td className="px-3 py-2 text-right font-mono text-blue-700">{outstanding > 0.005 ? money2(outstanding) : "–"}</td>
                    <td className="px-3 py-2 text-slate-600">{payableIn(q)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <div className="flex items-baseline justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">By client</h2>
            <span className="text-xs text-slate-400">earned versus still possible</span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                <th className="px-4 py-2 font-medium">Client</th>
                <th className="px-3 py-2 text-right font-medium">Net cleanup</th>
                <th className="px-3 py-2 text-right font-medium">Potential</th>
                <th className="px-3 py-2 text-right font-medium">Earned</th>
                <th className="px-3 py-2 text-right font-medium">Remaining</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clientList.map(([name, c]) => (
                <tr key={name}>
                  <td className="px-4 py-2 text-slate-900">{name}</td>
                  <td className="px-3 py-2 text-right font-mono">{isAdmin ? money(c.net) : "—"}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-500">{money2(c.potential)}</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">{money2(c.earned)}</td>
                  <td className="px-3 py-2 text-right font-mono text-slate-500">{money2(c.potential - c.earned)}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-slate-200 font-semibold">
                <td className="px-4 py-2">Total</td>
                <td className="px-3 py-2 text-right font-mono">{isAdmin ? money(clientList.reduce((t, [, c]) => t + c.net, 0)) : "—"}</td>
                <td className="px-3 py-2 text-right font-mono">{money2(totalPotential)}</td>
                <td className="px-3 py-2 text-right font-mono">{money2(clientList.reduce((t, [, c]) => t + c.earned, 0))}</td>
                <td className="px-3 py-2 text-right font-mono">
                  {money2(totalPotential - clientList.reduce((t, [, c]) => t + c.earned, 0))}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Line detail</h2>
          <p className="text-xs text-slate-400">every commission line that has crystallized, newest quarter first</p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-2 font-medium">Quarter</th>
              <th className="px-3 py-2 font-medium">Client</th>
              <th className="px-3 py-2 font-medium">Line</th>
              {isAdmin && <th className="px-3 py-2 text-right font-medium">Net</th>}
              <th className="px-3 py-2 text-right font-medium">Rate</th>
              <th className="px-3 py-2 text-right font-medium">Commission</th>
              <th className="px-3 py-2 font-medium">Deposit</th>
              <th className="px-3 py-2 font-medium">Balance</th>
              <th className="px-3 py-2 font-medium">Payable</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...lines]
              .sort((a, b) => b.quarter.localeCompare(a.quarter) || a.client.localeCompare(b.client))
              .map((l, i) => (
                <tr key={i}>
                  <td className="px-4 py-2 font-mono text-xs">{l.quarter}</td>
                  <td className="px-3 py-2 text-slate-900">{l.client}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{l.label}</td>
                  {isAdmin && <td className="px-3 py-2 text-right font-mono">{money(l.net)}</td>}
                  <td className="px-3 py-2 text-right font-mono text-xs">{(l.rate * 100).toFixed(1)}%</td>
                  <td className="px-3 py-2 text-right font-mono font-semibold">{money2(l.commission)}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{l.deposit ?? "—"}</td>
                  <td className="px-3 py-2 text-xs text-slate-500">{l.balance ?? "—"}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{payableIn(l.quarter)}</td>
                </tr>
              ))}
            {lines.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-6 text-center text-slate-400">
                  Nothing has crystallized yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Payout log</h2>
          <p className="text-xs text-slate-400">every quarterly payment, which is what the running totals above read from</p>
        </div>
        {isAdmin && <PayoutForm staff={payoutStaff} />}
        <table className="w-full border-t border-slate-100 text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-2 font-medium">Paid on</th>
              <th className="px-3 py-2 font-medium">To</th>
              <th className="px-3 py-2 font-medium">Quarter covered</th>
              <th className="px-3 py-2 text-right font-medium">Amount</th>
              <th className="px-3 py-2 font-medium">Method / note</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {payoutRows.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-2 font-mono text-xs">{p.paid_on}</td>
                <td className="px-3 py-2">{staffName.get(p.staff_id) ?? "—"}</td>
                <td className="px-3 py-2 font-mono text-xs">{p.quarter_covered}</td>
                <td className="px-3 py-2 text-right font-mono">{money2(Number(p.amount))}</td>
                <td className="px-3 py-2 text-slate-500">{p.method_note}</td>
                <td className="px-3 py-2 text-right">{isAdmin && <DeletePayoutButton id={p.id} />}</td>
              </tr>
            ))}
            {payoutRows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-sm text-slate-400">
                  No payouts recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
