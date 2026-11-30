"use client";

import { useState, useTransition } from "react";
import { reopenSignoff } from "../../timesheet/signoff-actions";

export function ReopenButton({ signoffId, name }: { signoffId: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <button
        disabled={pending}
        onClick={() => {
          if (!confirm(`Reopen ${name}'s sign-off? They'll be able to edit their hours and sign again.`)) return;
          setError(null);
          startTransition(async () => {
            const r = await reopenSignoff(signoffId);
            if (r.error) setError(r.error);
          });
        }}
        className="text-xs text-slate-500 underline hover:text-slate-900 disabled:opacity-50"
      >
        Reopen
      </button>
      {error && <span className="ml-2 text-xs text-red-600">{error}</span>}
    </span>
  );
}
