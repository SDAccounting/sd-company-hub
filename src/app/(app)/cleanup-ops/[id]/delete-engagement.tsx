"use client";

import { useState, useTransition } from "react";
import { deleteEngagement } from "../engagement-actions";

export function DeleteEngagement({
  engagementId,
  title,
  hoursCount,
  hoursTotal,
  stepCount,
}: {
  engagementId: string;
  title: string;
  hoursCount: number;
  hoursTotal: number;
  stepCount: number;
}) {
  const [open, setOpen] = useState(false);
  const [deleteHours, setDeleteHours] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="text-xs text-slate-400 hover:text-red-600">
        Delete this engagement…
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-red-200 bg-red-50 p-4">
      <h2 className="text-sm font-semibold text-red-800">Delete {title}?</h2>
      <p className="mt-1 text-sm text-red-700">
        This permanently removes the engagement, its accounts and its {stepCount} checklist steps. It can&apos;t be
        undone.
      </p>

      {hoursCount > 0 && (
        <fieldset className="mt-3 space-y-1.5 text-sm text-slate-700">
          <legend className="font-medium text-slate-900">
            {hoursTotal.toFixed(2)} hours are logged on it ({hoursCount} {hoursCount === 1 ? "entry" : "entries"}):
          </legend>
          <label className="flex items-start gap-2">
            <input type="radio" checked={!deleteHours} onChange={() => setDeleteHours(false)} className="mt-1" />
            <span>Keep the hours on the timesheets (they just lose their link to this engagement)</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" checked={deleteHours} onChange={() => setDeleteHours(true)} className="mt-1" />
            <span>Delete the hours too (they disappear from the timesheets and reports)</span>
          </label>
        </fieldset>
      )}

      {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

      <div className="mt-4 flex items-center gap-3">
        <button
          disabled={pending}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const result = await deleteEngagement(engagementId, deleteHours);
              if (result?.error) setError(result.error);
            });
          }}
          className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
        >
          {pending ? "Deleting…" : "Delete permanently"}
        </button>
        <button onClick={() => setOpen(false)} className="text-sm text-slate-600 hover:text-slate-900">
          Cancel
        </button>
      </div>
    </div>
  );
}
