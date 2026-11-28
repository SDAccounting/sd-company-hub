"use client";

import { useState, useTransition } from "react";
import { addAccount } from "../engagement-actions";
import { ACCOUNT_KIND_LABEL } from "@/lib/cleanup";
import type { CleanupAccountKind } from "@/lib/types";

const KINDS = Object.entries(ACCOUNT_KIND_LABEL) as [CleanupAccountKind, string][];

export function AddAccountForm({ engagementId }: { engagementId: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<CleanupAccountKind>("bank");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await addAccount(engagementId, kind, name);
      if (result.error) {
        setError(result.error);
      } else {
        setName("");
        setOpen(false);
      }
    });
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="px-4 py-2.5 text-xs text-slate-400 hover:text-slate-700">
        + Add account
      </button>
    );
  }

  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as CleanupAccountKind)}
          className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          {KINDS.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") setOpen(false);
          }}
          placeholder="e.g. RBC Chequing - 3705"
          className="min-w-48 flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button
          onClick={submit}
          disabled={pending}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {pending ? "Adding…" : "Add"}
        </button>
        <button onClick={() => setOpen(false)} className="text-xs text-slate-400 hover:text-slate-700">
          Cancel
        </button>
      </div>
      <p className="mt-1 text-xs text-slate-400">Adds this account&apos;s intake, categorization and reconciliation steps too.</p>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
