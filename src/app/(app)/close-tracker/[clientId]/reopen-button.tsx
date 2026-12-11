"use client";

import { useState, useTransition } from "react";
import { reopenClose } from "../actions";

export function ReopenButton({ closeId, clientId }: { closeId: string; clientId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => confirm("Reopen this month so it can be edited?") && start(async () => setError((await reopenClose(closeId, clientId)).error ?? null))}
        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        Reopen month
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
