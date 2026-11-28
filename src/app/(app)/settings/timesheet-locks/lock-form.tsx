"use client";

import { useActionState, useState } from "react";
import { lockPeriod } from "./actions";

function addDays(iso: string, days: number) {
  const d = new Date(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** One click to lock the pay period right after the last one that's locked. */
export function LockNextForm({ start, end }: { start: string; end: string }) {
  const [state, formAction, pending] = useActionState(lockPeriod, undefined);

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3 border-t border-slate-100 bg-slate-50 px-4 py-3">
      <input type="hidden" name="start" value={start} />
      <input type="hidden" name="end" value={end} />
      <input type="hidden" name="note" value="Bi-weekly pay period" />
      <span className="text-sm text-slate-600">
        Next pay period: <span className="font-medium text-slate-900">{start} → {end}</span>
      </span>
      <button
        type="submit"
        disabled={pending}
        onClick={(e) => {
          if (end >= new Date().toISOString().slice(0, 10) && !confirm(`${end} hasn't passed yet. Lock this period anyway?`)) {
            e.preventDefault();
          }
        }}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Locking…" : "Lock this period"}
      </button>
      {state?.error && <p className="w-full text-sm text-red-600">{state.error}</p>}
      {state && "success" in state && state.success && <p className="w-full text-sm text-emerald-600">{state.success}</p>}
    </form>
  );
}

export function LockForm({ suggestedStart }: { suggestedStart: string }) {
  const [state, formAction, pending] = useActionState(lockPeriod, undefined);
  const [start, setStart] = useState(suggestedStart);
  const [end, setEnd] = useState(suggestedStart ? addDays(suggestedStart, 13) : "");

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2 border-t border-slate-100 px-4 py-3">
      <div>
        <label className="block text-xs text-slate-500">Period start</label>
        <input
          type="date"
          name="start"
          required
          value={start}
          onChange={(e) => {
            setStart(e.target.value);
            if (e.target.value) setEnd(addDays(e.target.value, 13));
          }}
          className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        />
      </div>
      <div>
        <label className="block text-xs text-slate-500">Period end</label>
        <input
          type="date"
          name="end"
          required
          value={end}
          onChange={(e) => setEnd(e.target.value)}
          className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        />
      </div>
      <div className="min-w-48 flex-1">
        <label className="block text-xs text-slate-500">Note (optional)</label>
        <input
          name="note"
          placeholder="e.g. Everything before Nov 16 (history)"
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
      </div>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Locking…" : "Lock period"}
      </button>
      <p className="w-full text-xs text-slate-400">
        Picking a start date fills in a two-week end date. Change the end date to lock a longer stretch, like all of
        your history in one go.
      </p>
      {state?.error && <p className="w-full text-sm text-red-600">{state.error}</p>}
      {state && "success" in state && state.success && (
        <p className="w-full text-sm text-emerald-600">{state.success}</p>
      )}
    </form>
  );
}
