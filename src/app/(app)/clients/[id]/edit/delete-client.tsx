"use client";

import { useState, useTransition } from "react";
import { deleteClient } from "./delete-actions";

export interface DeleteSummary {
  hours: number;
  hourEntries: number;
  tasks: number;
  closes: number;
  remitCells: number;
  taxAccounts: number;
  accounts: number;
  engagements: number;
}

export function DeleteClient({ clientId, name, summary }: { clientId: string; name: string; summary: DeleteSummary }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const lines = [
    summary.hourEntries > 0 && `${summary.hourEntries} timesheet entr${summary.hourEntries === 1 ? "y" : "ies"} (${summary.hours.toFixed(2).replace(/\.00$/, "")} hours) logged to this client`,
    summary.tasks > 0 && `${summary.tasks} task${summary.tasks === 1 ? "" : "s"}`,
    summary.closes > 0 && `${summary.closes} month-end close${summary.closes === 1 ? "" : "s"}`,
    summary.remitCells > 0 && `${summary.remitCells} remittance tracking record${summary.remitCells === 1 ? "" : "s"}`,
    summary.taxAccounts > 0 && `${summary.taxAccounts} tax / remittance schedule line${summary.taxAccounts === 1 ? "" : "s"}`,
    summary.accounts > 0 && `${summary.accounts} bank / card account${summary.accounts === 1 ? "" : "s"}`,
  ].filter(Boolean) as string[];

  if (!open) {
    return (
      <div className="mt-8 rounded-xl border border-red-200 bg-white p-5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-red-500">Delete this client</h2>
        <p className="mt-2 text-sm text-slate-600">
          Permanently removes this client and its records. If you might need the history later, set the status to Inactive or Archived above instead.
        </p>
        <button onClick={() => setOpen(true)} className="mt-3 rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50">
          Delete client…
        </button>
      </div>
    );
  }

  const blocked = summary.engagements > 0;

  return (
    <div className="mt-8 rounded-xl border border-red-300 bg-red-50 p-5">
      <h2 className="text-sm font-semibold text-red-700">Delete {name}?</h2>
      {blocked ? (
        <p className="mt-2 text-sm text-red-800">
          This client has {summary.engagements} cleanup engagement{summary.engagements === 1 ? "" : "s"}. Delete {summary.engagements === 1 ? "it" : "them"} first from Cleanup Ops, then come back here.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-red-800">This can&apos;t be undone. It will permanently delete the client and:</p>
          <ul className="mt-2 list-disc pl-5 text-sm text-red-800">
            {lines.length > 0 ? lines.map((l) => <li key={l}>{l}</li>) : <li>Nothing else is attached to it.</li>}
          </ul>
          {summary.hourEntries > 0 && (
            <p className="mt-2 text-xs text-red-700">Those hours also disappear from staff timesheets and reports.</p>
          )}
          <label className="mt-4 block text-sm text-red-900">
            Type the client&apos;s name to confirm: <span className="font-semibold">{name}</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} className="mt-1 block w-full max-w-md rounded-md border border-red-300 bg-white px-3 py-2 text-sm" />
          </label>
        </>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex items-center gap-3">
        {!blocked && (
          <button
            disabled={pending || typed.trim() !== name}
            onClick={() => {
              setError(null);
              startTransition(async () => {
                const r = await deleteClient(clientId, typed);
                if (r?.error) setError(r.error);
              });
            }}
            className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-40"
          >
            {pending ? "Deleting…" : "Permanently delete"}
          </button>
        )}
        <button
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError(null);
          }}
          className="text-sm text-slate-600 hover:text-slate-900"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
