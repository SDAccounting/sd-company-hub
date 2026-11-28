"use client";

import { useActionState, useState, useTransition } from "react";
import { confirmIntake, dismissIntake } from "../intake-actions";
import { money, money2 } from "@/lib/cleanup-finance";

export interface IntakeRow {
  id: string;
  status: "pending" | "confirmed" | "dismissed";
  proposal_name: string;
  client_name: string;
  ignition_proposal_ref: string | null;
  accepted_at: string | null;
  total_value: number | null;
  match_reason: string | null;
  matched_client_id: string | null;
  review_note: string | null;
}

interface YearDraft {
  key: number;
  period_label: string;
  scope_label: string;
  total_fee: string;
  tax_carveout: string;
}

const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const label = "block text-xs font-medium uppercase tracking-wide text-slate-400";

function DismissButton({ id }: { id: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span>
      <button
        disabled={pending}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await dismissIntake(id);
            if (result.error) setError(result.error);
          });
        }}
        className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50"
      >
        {pending ? "…" : "Not a cleanup"}
      </button>
      {error && <span className="ml-2 text-xs text-red-600">{error}</span>}
    </span>
  );
}

function ConfirmPanel({
  row,
  clients,
  staff,
  onClose,
}: {
  row: IntakeRow;
  clients: { id: string; name: string }[];
  staff: { id: string; name: string; earns: boolean }[];
  onClose: () => void;
}) {
  const [state, formAction, pending] = useActionState(confirmIntake, undefined);
  const [clientId, setClientId] = useState(row.matched_client_id ?? "");
  const [newClientName, setNewClientName] = useState(row.matched_client_id ? "" : row.client_name);
  const [years, setYears] = useState<YearDraft[]>([
    { key: 1, period_label: "", scope_label: row.proposal_name, total_fee: "", tax_carveout: "" },
  ]);

  const declared = Number(row.total_value ?? 0);
  const entered = years.reduce((t, y) => t + Number(y.total_fee || 0), 0);
  const carve = years.reduce((t, y) => t + Number(y.tax_carveout || 0), 0);
  const drift = declared > 0 ? entered - declared : 0;
  const update = (key: number, patch: Partial<YearDraft>) =>
    setYears((cur) => cur.map((y) => (y.key === key ? { ...y, ...patch } : y)));

  if (state && "success" in state && state.success) {
    return (
      <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        {state.success} They&apos;re in the tracker now, each with its checklist.
        <button onClick={onClose} className="ml-3 underline">
          Close
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} className="mt-3 space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <input type="hidden" name="queueId" value={row.id} />
      <input type="hidden" name="years" value={JSON.stringify(years)} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Existing client</label>
          <select
            name="clientId"
            value={clientId}
            onChange={(e) => {
              setClientId(e.target.value);
              if (e.target.value) setNewClientName("");
            }}
            className={input}
          >
            <option value="">Create new…</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>New client name</label>
          <input
            name="newClientName"
            value={newClientName}
            onChange={(e) => {
              setNewClientName(e.target.value);
              if (e.target.value) setClientId("");
            }}
            disabled={Boolean(clientId)}
            className={input}
          />
        </div>
        <div>
          <label className={label}>Assign the work to</label>
          <select name="assignedStaffId" defaultValue="" className={input}>
            <option value="">Unassigned</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={label}>Commission to</label>
          <select name="commissionStaffId" defaultValue={staff.find((s) => s.earns)?.id ?? ""} className={input}>
            <option value="">Nobody</option>
            {staff
              .filter((s) => s.earns)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </div>
      </div>

      <div className="space-y-3">
        {years.map((y, i) => (
          <div key={y.key} className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">Year {i + 1}</span>
              {years.length > 1 && (
                <button
                  type="button"
                  onClick={() => setYears((cur) => cur.filter((x) => x.key !== y.key))}
                  className="text-xs text-slate-400 hover:text-red-600"
                >
                  Remove
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div>
                <label className={label}>Year</label>
                <input value={y.period_label} onChange={(e) => update(y.key, { period_label: e.target.value })} placeholder="FY2024" className={input} />
              </div>
              <div>
                <label className={label}>Total fee</label>
                <input type="number" step="0.01" value={y.total_fee} onChange={(e) => update(y.key, { total_fee: e.target.value })} className={input} />
              </div>
              <div>
                <label className={label}>Tax carve-out</label>
                <input type="number" step="0.01" value={y.tax_carveout} onChange={(e) => update(y.key, { tax_carveout: e.target.value })} className={input} />
              </div>
              <div>
                <label className={label}>Net</label>
                <div className="px-2 py-1.5 font-mono text-sm text-slate-800">
                  {money2(Number(y.total_fee || 0) - Number(y.tax_carveout || 0))}
                </div>
              </div>
            </div>
            <div className="mt-2">
              <label className={label}>Description</label>
              <input value={y.scope_label} onChange={(e) => update(y.key, { scope_label: e.target.value })} className={input} />
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            setYears((cur) => [
              ...cur,
              { key: Math.max(...cur.map((y) => y.key)) + 1, period_label: "", scope_label: row.proposal_name, total_fee: "", tax_carveout: "" },
            ])
          }
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
        >
          + Add another year
        </button>
      </div>

      <div className="rounded-lg bg-white px-3 py-2 text-xs text-slate-600">
        Entered {money(entered)} across {years.length} year{years.length > 1 ? "s" : ""}, carve-outs {money(carve)}, net
        commissionable <span className="font-mono font-semibold text-slate-900">{money(entered - carve)}</span>.
        {declared > 0 && (
          <>
            {" "}
            Ignition put the proposal at {money(declared)}
            {Math.abs(drift) > 0.5 ? (
              <span className="text-amber-700">
                , so you are {drift > 0 ? "over" : "under"} by {money(Math.abs(drift))}. That&apos;s fine when the
                proposal also covers ongoing monthly work, worth a second look otherwise.
              </span>
            ) : (
              <span className="text-emerald-700">, which matches.</span>
            )}
          </>
        )}
      </div>

      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{state.error}</p>}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {pending ? "Creating…" : "Create tracker rows and checklists"}
        </button>
        <button type="button" onClick={onClose} className="text-sm text-slate-500 hover:text-slate-900">
          Cancel
        </button>
      </div>
    </form>
  );
}

export function IntakeList({
  rows,
  clients,
  staff,
}: {
  rows: IntakeRow[];
  clients: { id: string; name: string }[];
  staff: { id: string; name: string; earns: boolean }[];
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const pending = rows.filter((r) => r.status === "pending");
  const handled = rows.filter((r) => r.status !== "pending");

  return (
    <div className="mt-6 space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-baseline justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Waiting on you</h2>
          <span className="text-xs text-slate-400">{pending.length} accepted proposals</span>
        </div>
        {pending.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-500">
            Nothing waiting. New accepted cleanup proposals appear here automatically.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {pending.map((row) => (
              <li key={row.id} className="px-4 py-3">
                <div className="flex flex-wrap items-start gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-900">{row.client_name}</div>
                    <div className="text-xs text-slate-600">{row.proposal_name}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      {row.ignition_proposal_ref && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5">{row.ignition_proposal_ref}</span>
                      )}
                      {row.accepted_at && <span>accepted {row.accepted_at.slice(0, 10)}</span>}
                      {row.total_value !== null && <span>value {money(Number(row.total_value))}</span>}
                      {row.matched_client_id ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-700">client matched</span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-700">new client</span>
                      )}
                    </div>
                    {row.match_reason && <div className="mt-1 text-[11px] text-slate-400">flagged because: {row.match_reason}</div>}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setOpenId(openId === row.id ? null : row.id)}
                      className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
                    >
                      Confirm and split
                    </button>
                    <DismissButton id={row.id} />
                  </div>
                </div>
                {openId === row.id && (
                  <ConfirmPanel row={row} clients={clients} staff={staff} onClose={() => setOpenId(null)} />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {handled.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Already reviewed</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                <th className="px-4 py-2 font-medium">Client</th>
                <th className="px-3 py-2 font-medium">Proposal</th>
                <th className="px-3 py-2 font-medium">Ref</th>
                <th className="px-3 py-2 font-medium">Outcome</th>
                <th className="px-3 py-2 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {handled.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-2 font-medium text-slate-900">{row.client_name}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{row.proposal_name}</td>
                  <td className="px-3 py-2 font-mono text-xs">{row.ignition_proposal_ref ?? "—"}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        row.status === "confirmed" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-500">{row.review_note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
        <span className="font-semibold text-slate-800">How proposals get here:</span> a scheduled job reads accepted
        proposals out of Ignition and posts the ones whose wording suggests cleanup or catch-up work to the Hub.
        Anything it is unsure about still lands here rather than being dropped, so the failure mode is an extra row to
        dismiss, not a missed engagement.
      </div>
    </div>
  );
}
