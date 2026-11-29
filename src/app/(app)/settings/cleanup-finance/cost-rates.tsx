"use client";

import { useActionState } from "react";
import { addCostRate } from "../../cleanup-ops/billing-actions";

export interface StaffRateRow {
  id: string;
  name: string;
  current: { rate: number; from: string } | null;
  history: { rate: number; from: string }[];
}

const money = (v: number) => `$${v.toFixed(2)}`;

function NewRate({ staffId }: { staffId: string }) {
  const [state, formAction, pending] = useActionState(addCostRate, undefined);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="staffId" value={staffId} />
      <input name="rate" type="number" step="0.01" min="0.01" placeholder="$/h" className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm" />
      <input name="effectiveFrom" type="date" defaultValue={new Date().toISOString().slice(0, 10)} className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        {pending ? "…" : "Save"}
      </button>
      {state?.error && <span className="text-[11px] text-red-600">{state.error}</span>}
    </form>
  );
}

export function CostRates({ rows, bare = false }: { rows: StaffRateRow[]; bare?: boolean }) {
  return (
    <div className={bare ? "overflow-hidden rounded-xl border border-slate-200 bg-white" : "mt-8 max-w-4xl rounded-lg border border-slate-200 bg-white"}>
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-slate-900">Hourly cost rates (wages)</h2>
        <p className="mt-1 text-xs text-slate-500">
          What each person costs the firm per hour, which Pricing measures margin against. Admin only. Rates are
          effective-dated, so a raise adds a row and last year&apos;s margins keep costing at last year&apos;s rate.
        </p>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
            <th className="px-5 py-2 font-medium">Person</th>
            <th className="px-3 py-2 text-right font-medium">Current rate</th>
            <th className="px-3 py-2 font-medium">From</th>
            <th className="px-3 py-2 font-medium">History</th>
            <th className="px-3 py-2 font-medium">Set a new rate</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="px-5 py-2.5 font-medium text-slate-900">{r.name}</td>
              <td className="px-3 py-2.5 text-right font-mono">
                {r.current ? (
                  money(r.current.rate)
                ) : (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-700">none on file</span>
                )}
              </td>
              <td className="px-3 py-2.5 text-xs text-slate-600">{r.current?.from ?? "—"}</td>
              <td className="px-3 py-2.5 text-[11px] text-slate-500">
                {r.history.length ? r.history.map((h) => `${money(h.rate)} from ${h.from}`).join(", ") : "—"}
              </td>
              <td className="px-3 py-2.5">
                <NewRate staffId={r.id} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
