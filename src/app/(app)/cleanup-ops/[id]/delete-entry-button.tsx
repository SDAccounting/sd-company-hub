"use client";

import { useState, useTransition } from "react";
import { deleteWorkLogEntry } from "../actions";

export function DeleteEntryButton({ entryId, engagementId }: { entryId: string; engagementId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="flex flex-col items-end">
      <button
        disabled={pending}
        onClick={() => {
          if (!confirm("Delete this work log entry? It also comes off the timesheet.")) return;
          setError(null);
          startTransition(async () => {
            const result = await deleteWorkLogEntry(entryId, engagementId);
            if (result.error) setError(result.error);
          });
        }}
        className="text-xs text-slate-400 hover:text-red-600 disabled:opacity-50"
      >
        {pending ? "Deleting…" : "Delete"}
      </button>
      {error && <span className="max-w-48 text-right text-[11px] text-red-600">{error}</span>}
    </span>
  );
}
