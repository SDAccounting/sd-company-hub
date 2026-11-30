"use client";

import { useActionState, useTransition } from "react";
import { addHoliday, deleteHoliday } from "./actions";

export function AddHolidayForm() {
  const [state, formAction, pending] = useActionState(addHoliday, undefined);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3 border-t border-slate-100 px-4 py-3">
      <label className="text-xs text-slate-500">
        Date
        <input type="date" name="date" required className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
      </label>
      <label className="min-w-48 flex-1 text-xs text-slate-500">
        Name
        <input name="name" required placeholder="e.g. Civic Holiday" className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
      </label>
      <button disabled={pending} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
        {pending ? "Adding…" : "Add holiday"}
      </button>
      {state && "error" in state && state.error && <span className="text-xs text-red-600">{state.error}</span>}
      {state && "success" in state && state.success && <span className="text-xs text-emerald-700">{state.success}</span>}
    </form>
  );
}

export function DeleteHolidayButton({ date, name }: { date: string; name: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <button
      disabled={pending}
      onClick={() => {
        if (!confirm(`Remove ${name} (${date})? Staff will be able to log hours on that day again.`)) return;
        startTransition(async () => {
          await deleteHoliday(date);
        });
      }}
      className="text-xs text-slate-400 hover:text-red-600 disabled:opacity-50"
    >
      Remove
    </button>
  );
}
