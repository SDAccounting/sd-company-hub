"use client";

import { useActionState } from "react";
import { saveMarginSettings } from "../billing-actions";

export function MarginSettingsForm({
  targetPct,
  floorPct,
  overheadPct,
  fallbackCost,
}: {
  targetPct: number;
  floorPct: number;
  overheadPct: number;
  fallbackCost: number;
}) {
  const [state, formAction, pending] = useActionState(saveMarginSettings, undefined);
  const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  const label = "block text-xs font-medium uppercase tracking-wide text-slate-400";

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      <div className="w-24">
        <label className={label}>Target %</label>
        <input name="targetPct" type="number" step="1" defaultValue={targetPct} className={input} />
      </div>
      <div className="w-24">
        <label className={label}>Floor %</label>
        <input name="floorPct" type="number" step="1" defaultValue={floorPct} className={input} />
      </div>
      <div className="w-28" title="Loading applied to every wage rate so margin is measured against burdened cost. 0 means bare wages.">
        <label className={label}>Overhead %</label>
        <input name="overheadPct" type="number" step="5" defaultValue={overheadPct} className={input} />
      </div>
      <div className="w-28">
        <label className={label}>Fallback $/h</label>
        <input name="fallbackCost" type="number" step="1" defaultValue={fallbackCost} className={input} />
      </div>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        {pending ? "Saving…" : "Apply"}
      </button>
      {state?.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
