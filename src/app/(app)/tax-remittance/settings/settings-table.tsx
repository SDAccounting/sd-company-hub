"use client";

import { useState } from "react";
import { RemitSchedule } from "../../clients/[id]/remit-schedule";
import { REMIT_TYPES, frequencyLabel, type MonthEndSetup, type ScheduleRow } from "@/lib/remit";

export interface SettingsClient {
  id: string;
  name: string;
  email: string;
  ownerId: string | null;
  contactFirst: string;
  notes: string;
  monthEnd: MonthEndSetup;
  rows: ScheduleRow[];
}

function Summary({ row }: { row: ScheduleRow }) {
  if (row.months.length === 0) return <span className="text-xs text-slate-300">—</span>;
  const f = frequencyLabel(row.months);
  return (
    <div>
      <div className="text-xs font-medium text-slate-700">{f}</div>
      {f !== "Monthly" && <div className="font-mono text-[10px] leading-tight text-slate-400">{row.months.join(",")}</div>}
      {row.wePay && <span className="mt-0.5 inline-block rounded bg-blue-100 px-1 text-[9px] font-semibold text-blue-800">WE PAY</span>}
      {!row.weFile && <span className="ml-0.5 mt-0.5 inline-block rounded bg-amber-100 px-1 text-[9px] font-semibold text-amber-800">CLIENT FILES</span>}
    </div>
  );
}

export function SettingsTable({ clients, staff }: { clients: SettingsClient[]; staff: { id: string; name: string }[] }) {
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const nameOf = (id: string | null) => staff.find((s) => s.id === id)?.name ?? "—";
  const shown = clients.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));
  const editing = clients.find((c) => c.id === editingId) ?? null;
  const get = (c: SettingsClient, key: string) => c.rows.find((r) => r.key === key)!;
  const otherOn = (c: SettingsClient) =>
    REMIT_TYPES.filter((t) => t.other && !["etd_10", "etd_b"].includes(t.key) && get(c, t.key).months.length > 0).map((t) => t.label.replace(/ \(.*\)$/, ""));

  return (
    <>
      <div className="flex items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search client…"
          className="w-64 rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <span className="text-xs text-slate-400">
          {shown.length} client{shown.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-3 py-3 font-medium">Owner</th>
              <th className="px-3 py-3 font-medium">Email</th>
              <th className="px-3 py-3 font-medium">HST</th>
              <th className="px-3 py-3 font-medium">WSIB</th>
              <th className="px-3 py-3 font-medium">ETD</th>
              <th className="px-3 py-3 font-medium">Year-end</th>
              <th className="px-3 py-3 font-medium">Month-end</th>
              <th className="px-3 py-3 font-medium">Other</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => (
              <tr key={c.id} onClick={() => setEditingId(c.id)} className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50">
                <td className="px-4 py-2 font-medium text-slate-900">{c.name}</td>
                <td className="px-3 py-2 text-xs">{nameOf(c.ownerId)}</td>
                <td className="max-w-40 truncate px-3 py-2 text-xs text-slate-500">{c.email || "—"}</td>
                <td className="px-3 py-2">
                  <Summary row={get(c, "hst")} />
                </td>
                <td className="px-3 py-2">
                  <Summary row={get(c, "wsib")} />
                </td>
                <td className="px-3 py-2">
                  {(["etd_10", "etd", "etd_b"] as const).some((k) => get(c, k).months.length > 0) ? (
                    <div className="space-y-1">
                      {(["etd_10", "etd", "etd_b"] as const).filter((k) => get(c, k).months.length > 0).map((k) => (
                        <div key={k} className="flex items-start gap-1.5">
                          <span className="mt-0.5 w-7 shrink-0 text-[10px] font-semibold text-slate-400">{k === "etd_10" ? "10th" : k === "etd" ? "15th" : "25th"}</span>
                          <Summary row={get(c, k)} />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-slate-300">—</span>
                  )}
                </td>
                <td className="px-3 py-2 font-mono text-xs">{get(c, "ye").months[0] ?? <span className="text-slate-300">—</span>}</td>
                <td className="px-3 py-2 text-xs capitalize text-slate-600">{c.monthEnd.freq === "none" ? <span className="text-slate-300">—</span> : c.monthEnd.freq}</td>
                <td className="max-w-48 px-3 py-2 text-xs text-slate-500">{otherOn(c).join(" · ") || <span className="text-slate-300">—</span>}</td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                  No clients match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setEditingId(null)} />
          <div className="relative my-6 w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">{editing.name}</h2>
                <p className="text-xs text-slate-500">Changes here also show on the client&apos;s Tax &amp; Payroll tab.</p>
              </div>
              <button onClick={() => setEditingId(null)} className="text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </div>
            <RemitSchedule
              key={editing.id}
              clientId={editing.id}
              rows={editing.rows}
              ownerStaffId={editing.ownerId}
              contactFirst={editing.contactFirst}
              notes={editing.notes}
              monthEnd={editing.monthEnd}
              staff={staff}
              startEditing
              onClose={() => setEditingId(null)}
            />
          </div>
        </div>
      )}
    </>
  );
}
