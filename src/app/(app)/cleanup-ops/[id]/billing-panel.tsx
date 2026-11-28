"use client";

import { useActionState, useState, useTransition } from "react";
import { addExtraFee, deleteExtraFee, saveBilling, setExtraFeePaid } from "../billing-actions";
import {
  balanceCollected,
  balanceExpected,
  collected,
  depositCollected,
  depositExpected,
  money2,
  remaining,
  type BillingRow,
  type ExtraFeeRow,
} from "@/lib/cleanup-finance";

const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const label = "block text-xs font-medium uppercase tracking-wide text-slate-400";

function pct(rate: number | null) {
  return rate === null || rate === undefined ? "" : String(Math.round(Number(rate) * 10000) / 100);
}

function ExtraFeeRowView({ fee, engagementId }: { fee: ExtraFeeRow; engagementId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<{ error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) setError(result.error);
    });
  }

  return (
    <li className="flex flex-wrap items-center gap-3 py-2 text-sm">
      <span className="min-w-48 flex-1 text-slate-900">{fee.description}</span>
      <span className="font-mono text-slate-700">{money2(Number(fee.net_amount))}</span>
      <label className="flex items-center gap-1 text-xs text-slate-500">
        Paid
        <input
          type="date"
          defaultValue={fee.paid_on ?? ""}
          disabled={pending}
          onChange={(e) => run(() => setExtraFeePaid(fee.id, engagementId, e.target.value || null))}
          className="rounded-md border border-slate-300 px-1.5 py-1 text-xs"
        />
      </label>
      <button
        disabled={pending}
        onClick={() => {
          if (confirm(`Delete "${fee.description}"?`)) run(() => deleteExtraFee(fee.id, engagementId));
        }}
        className="text-xs text-slate-400 hover:text-red-600"
      >
        Delete
      </button>
      {error && <span className="w-full text-xs text-red-600">{error}</span>}
    </li>
  );
}

export function BillingPanel({
  engagementId,
  billing,
  fees,
  staff,
  defaultRatePct,
}: {
  engagementId: string;
  billing: BillingRow | null;
  fees: ExtraFeeRow[];
  staff: { id: string; name: string }[];
  defaultRatePct: number;
}) {
  const [state, formAction, pending] = useActionState(saveBilling, undefined);
  const [feeState, feeAction, feePending] = useActionState(addExtraFee, undefined);
  const [billingType, setBillingType] = useState(billing?.billing_type ?? "fifty_fifty");

  return (
    <div className="space-y-5 px-4 pb-4">
      {billing && (
        <div className="grid gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 sm:grid-cols-4">
          <div>
            Net fee <div className="font-mono text-sm text-slate-900">{money2(Number(billing.net_fee))}</div>
          </div>
          <div>
            Deposit {billing.deposit_paid_on ? "collected" : "due"}
            <div className="font-mono text-sm text-slate-900">
              {money2(billing.deposit_paid_on ? depositCollected(billing) : depositExpected(billing))}
            </div>
          </div>
          <div>
            Balance {billing.balance_paid_on ? "collected" : "due"}
            <div className="font-mono text-sm text-slate-900">
              {money2(billing.balance_paid_on ? balanceCollected(billing) : balanceExpected(billing))}
            </div>
          </div>
          <div>
            Collected / remaining
            <div className="font-mono text-sm text-slate-900">
              {money2(collected(billing))} / {money2(remaining(billing))}
            </div>
          </div>
        </div>
      )}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="engagementId" value={engagementId} />
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className={label}>Total fee</label>
            <input name="totalFee" type="number" step="0.01" min="0" defaultValue={billing?.total_fee ?? ""} className={input} />
          </div>
          <div>
            <label className={label}>Tax carve-out</label>
            <input name="taxCarveout" type="number" step="0.01" min="0" defaultValue={billing?.tax_carveout ?? 0} className={input} />
          </div>
          <div>
            <label className={label}>Billing type</label>
            <select
              name="billingType"
              value={billingType}
              onChange={(e) => setBillingType(e.target.value as typeof billingType)}
              className={input}
            >
              <option value="fifty_fifty">50% deposit / 50% on completion</option>
              <option value="upfront_100">100% up front (one payment)</option>
              <option value="custom">Custom (use the amounts below)</option>
            </select>
          </div>
          <div>
            <label className={label}>Excluded setup fees</label>
            <input name="excludedSetupFees" type="number" step="0.01" min="0" defaultValue={billing?.excluded_setup_fees ?? 0} className={input} />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className={label}>{billingType === "upfront_100" ? "Payment date" : "Deposit paid on"}</label>
            <input name="depositPaidOn" type="date" defaultValue={billing?.deposit_paid_on ?? ""} className={input} />
          </div>
          {billingType !== "upfront_100" && (
            <div>
              <label className={label}>Balance paid on</label>
              <input name="balancePaidOn" type="date" defaultValue={billing?.balance_paid_on ?? ""} className={input} />
            </div>
          )}
          {billingType === "custom" && (
            <>
              <div>
                <label className={label}>Deposit collected</label>
                <input name="depositOverride" type="number" step="0.01" min="0" defaultValue={billing?.deposit_collected_override ?? ""} placeholder="half of net" className={input} />
              </div>
              <div>
                <label className={label}>Balance collected</label>
                <input name="balanceOverride" type="number" step="0.01" min="0" defaultValue={billing?.balance_collected_override ?? ""} placeholder="half of net" className={input} />
              </div>
            </>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className={label}>Commission to</label>
            <select name="commissionStaffId" defaultValue={billing?.commission_staff_id ?? ""} className={input}>
              <option value="">Nobody</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>Rate % (override)</label>
            <input name="commissionRatePct" type="number" step="0.01" min="0" max="100" defaultValue={pct(billing?.commission_rate ?? null)} placeholder={`${defaultRatePct} (default)`} className={input} />
          </div>
          <div className="sm:col-span-2">
            <label className={label}>Tax carve-out note</label>
            <input name="carveoutNote" defaultValue={billing?.carveout_note ?? ""} className={input} />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="carveoutConfirmed" defaultChecked={billing?.carveout_confirmed ?? false} className="h-4 w-4 accent-slate-900" />
          Tax carve-out confirmed
        </label>

        {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
        {state && "success" in state && state.success && <p className="text-sm text-emerald-600">{state.success}</p>}
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save billing"}
        </button>
      </form>

      <div className="border-t border-slate-100 pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Additional fees</h3>
        <ul className="divide-y divide-slate-100">
          {fees.map((f) => (
            <ExtraFeeRowView key={f.id} fee={f} engagementId={engagementId} />
          ))}
          {fees.length === 0 && <li className="py-2 text-sm text-slate-400">No additional fees on this year.</li>}
        </ul>

        <form action={feeAction} className="mt-3 flex flex-wrap items-end gap-2">
          <input type="hidden" name="engagementId" value={engagementId} />
          <div className="min-w-48 flex-1">
            <label className={label}>Description</label>
            <input name="description" required placeholder="e.g. 7 additional credit cards @ $300" className={input} />
          </div>
          <div className="w-28">
            <label className={label}>Amount</label>
            <input name="amount" type="number" step="0.01" min="0.01" required className={input} />
          </div>
          <div className="w-28">
            <label className={label}>Tax carve-out</label>
            <input name="taxCarveout" type="number" step="0.01" min="0" defaultValue={0} className={input} />
          </div>
          <div>
            <label className={label}>Paid on</label>
            <input name="paidOn" type="date" className={input} />
          </div>
          <label className="mb-2 flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" name="commissionable" defaultChecked className="h-4 w-4 accent-slate-900" />
            Commissionable
          </label>
          <button
            type="submit"
            disabled={feePending}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {feePending ? "Adding…" : "+ Add fee"}
          </button>
          {feeState?.error && <p className="w-full text-sm text-red-600">{feeState.error}</p>}
        </form>
      </div>
    </div>
  );
}
