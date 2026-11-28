"use client";

import { useActionState } from "react";
import { recordPayout } from "../billing-actions";

function currentQuarter() {
  const d = new Date();
  return `${d.getUTCFullYear()}-Q${Math.ceil((d.getUTCMonth() + 1) / 3)}`;
}

export function PayoutForm({ staff }: { staff: { id: string; name: string }[] }) {
  const [state, formAction, pending] = useActionState(recordPayout, undefined);
  const input = "mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm";

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3 px-4 py-3">
      <div>
        <label className="block text-xs text-slate-500">To</label>
        <select name="staffId" defaultValue={staff[0]?.id ?? ""} className={input}>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs text-slate-500">Paid on</label>
        <input type="date" name="paidOn" required defaultValue={new Date().toISOString().slice(0, 10)} className={input} />
      </div>
      <div>
        <label className="block text-xs text-slate-500">Quarter</label>
        <input name="quarter" required defaultValue={currentQuarter()} placeholder="2026-Q3" className={`${input} w-28`} />
      </div>
      <div>
        <label className="block text-xs text-slate-500">Amount</label>
        <input name="amount" type="number" step="0.01" min="0.01" required className={`${input} w-32`} />
      </div>
      <div className="min-w-40 flex-1">
        <label className="block text-xs text-slate-500">Method / note</label>
        <input name="method" placeholder="e-transfer" className={`${input} w-full`} />
      </div>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Saving…" : "Record payout"}
      </button>
      {state?.error && <p className="w-full text-sm text-red-600">{state.error}</p>}
      {state && "success" in state && state.success && <p className="w-full text-sm text-emerald-600">{state.success}</p>}
    </form>
  );
}
