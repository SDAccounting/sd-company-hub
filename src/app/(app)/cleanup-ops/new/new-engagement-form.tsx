"use client";

import { useActionState, useState } from "react";
import { createEngagement } from "../engagement-actions";
import { ACCOUNT_KIND_LABEL } from "@/lib/cleanup";
import type { CleanupAccountKind } from "@/lib/types";

interface AccountRow {
  kind: CleanupAccountKind;
  name: string;
}

const KINDS = Object.entries(ACCOUNT_KIND_LABEL) as [CleanupAccountKind, string][];

export function NewEngagementForm({
  clients,
  staff,
}: {
  clients: { id: string; display_name: string }[];
  staff: { id: string; full_name: string }[];
}) {
  const [state, formAction, pending] = useActionState(createEngagement, undefined);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);

  const input = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";
  const label = "block text-xs font-medium uppercase tracking-wide text-slate-400";

  return (
    <form action={formAction} className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
      <div>
        <label className={label}>Client</label>
        <select name="clientId" required defaultValue="" className={input}>
          <option value="" disabled>
            Pick a client…
          </option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.display_name}
            </option>
          ))}
        </select>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label}>Year / period</label>
          <input name="periodLabel" required placeholder="FY2026" className={input} />
        </div>
        <div>
          <label className={label}>Assigned to</label>
          <select name="assignedStaffId" defaultValue="" className={input}>
            <option value="">Unassigned</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className={label}>Description</label>
        <input
          name="scopeLabel"
          placeholder="FY2026 Cleanup (Jul 2025 – Jun 2026) incl. T2"
          className={input}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label}>Period start (optional)</label>
          <input type="date" name="periodStart" className={input} />
        </div>
        <div>
          <label className={label}>Period end (optional)</label>
          <input type="date" name="periodEnd" className={input} />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <label className={label}>Accounts to work</label>
          <button
            type="button"
            onClick={() => setAccounts((prev) => [...prev, { kind: "bank", name: "" }])}
            className="text-xs text-slate-500 hover:text-slate-900"
          >
            + Add account
          </button>
        </div>
        <ul className="mt-2 space-y-2">
          {accounts.map((a, i) => (
            <li key={i} className="flex gap-2">
              <select
                value={a.kind}
                onChange={(e) =>
                  setAccounts((prev) =>
                    prev.map((row, j) => (j === i ? { ...row, kind: e.target.value as CleanupAccountKind } : row)),
                  )
                }
                className="rounded-md border border-slate-300 px-2 py-2 text-sm"
              >
                {KINDS.map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </select>
              <input
                value={a.name}
                onChange={(e) =>
                  setAccounts((prev) => prev.map((row, j) => (j === i ? { ...row, name: e.target.value } : row)))
                }
                placeholder="e.g. RBC Chequing - 3705"
                className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={() => setAccounts((prev) => prev.filter((_, j) => j !== i))}
                className="text-xs text-slate-400 hover:text-red-600"
              >
                Remove
              </button>
            </li>
          ))}
          {accounts.length === 0 && (
            <li className="text-xs text-slate-400">
              No accounts yet. Add every bank account, card, loan, HST/payroll/WSIB/corporate tax account being
              cleaned up. You can also add more later.
            </li>
          )}
        </ul>
        <input type="hidden" name="accounts" value={JSON.stringify(accounts)} />
      </div>

      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Creating…" : "Create engagement"}
      </button>
    </form>
  );
}
