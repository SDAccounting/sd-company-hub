"use client";

import { useState, useTransition } from "react";
import { deletePayout } from "../billing-actions";

export function DeletePayoutButton({ id }: { id: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span>
      {error && <span className="mr-2 text-xs text-red-600">{error}</span>}
      <button
        disabled={pending}
        onClick={() => {
          if (!confirm("Delete this payout record? Accrued-and-owed goes back up by its amount.")) return;
          setError(null);
          startTransition(async () => {
            const result = await deletePayout(id);
            if (result.error) setError(result.error);
          });
        }}
        className="text-xs text-slate-400 hover:text-red-600 disabled:opacity-50"
      >
        Delete
      </button>
    </span>
  );
}
