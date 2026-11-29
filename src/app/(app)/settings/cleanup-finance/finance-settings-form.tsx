"use client";

import { useActionState } from "react";
import { saveFinanceSettings } from "../../cleanup-ops/billing-actions";

export function FinanceSettingsForm({
  defaultRatePct,
  staff,
  bare = false,
}: {
  defaultRatePct: number;
  staff: { id: string; name: string; earns: boolean; ratePct: string }[];
  bare?: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveFinanceSettings, undefined);

  return (
    <form action={formAction} className={bare ? "max-w-2xl space-y-5" : "mt-6 max-w-2xl space-y-5 rounded-lg border border-slate-200 bg-white p-5"}>
      <div>
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-400">
          Default commission rate (%)
        </label>
        <input
          name="defaultRatePct"
          type="number"
          step="0.01"
          min="0"
          max="100"
          required
          defaultValue={defaultRatePct}
          className="mt-1 w-32 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
      </div>

      <div>
        <div className="text-xs font-medium uppercase tracking-wide text-slate-400">Staff</div>
        <ul className="mt-2 divide-y divide-slate-100">
          {staff.map((s) => (
            <li key={s.id} className="flex items-center gap-4 py-2.5">
              <span className="w-40 text-sm text-slate-900">{s.name}</span>
              <label className="flex items-center gap-2 text-sm text-slate-600">
                <input type="checkbox" name={`earns_${s.id}`} defaultChecked={s.earns} className="h-4 w-4 accent-slate-900" />
                Earns commission
              </label>
              <label className="ml-auto flex items-center gap-2 text-xs text-slate-500">
                Personal rate %
                <input
                  name={`rate_${s.id}`}
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  defaultValue={s.ratePct}
                  placeholder="default"
                  className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm"
                />
              </label>
            </li>
          ))}
        </ul>
      </div>

      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state && "success" in state && state.success && <p className="text-sm text-emerald-600">{state.success}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
