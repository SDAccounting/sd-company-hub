"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { updateRemitCell, updateMonthEnd, updateFinancialsSent, proofUrl, sendTestReminder, type CellAction } from "./actions";
import { REMIT_BY_KEY, MONTH_FULL, MONTHS, shortLabel } from "@/lib/remit";

const MONTHS_IDX: Record<string, number> = Object.fromEntries(MONTHS.map((m, i) => [m, i]));
import {
  TYPE_BY_KEY,
  dueLabel,
  cellStatus,
  isApprovedCell,
  isComplete,
  stagesFor,
  stageLabels,
  workDone,
  type CellData,
  type CellStatus,
  type TypeSetup,
} from "@/lib/remit-logic";

export interface BoardRow {
  clientId: string;
  name: string;
  ownerId: string | null;
  notes: string;
  types: Record<string, { stateMonth: string; cell: CellData; setup: TypeSetup }>;
  /** Clients worked in the Close Tracker: their month-end box ticks automatically, never by hand. */
  autoMonthEnd: boolean;
  monthEnd: { applies: boolean; date: string | null; by: string | null };
  financialsSent: { date: string | null; by: string | null };
}

export interface OverdueItem {
  clientId: string;
  clientName: string;
  ownerId: string | null;
  field: string;
  month: string;
  monthsLate: number;
  cell: CellData;
  setup: TypeSetup;
}

interface Selected {
  clientId: string;
  clientName: string;
  ownerId: string | null;
  month: string;
  field: string;
}

const STATUS_STYLE: Record<CellStatus, string> = {
  complete: "border-emerald-200 bg-emerald-50 text-emerald-800",
  partial: "border-amber-200 bg-amber-50 text-amber-800",
  outstanding: "border-slate-200 bg-white text-slate-500",
};
const STATUS_LABEL: Record<CellStatus, string> = { complete: "Done", partial: "In progress", outstanding: "To do" };

const fmtDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
const todayISO = () => new Date().toISOString().slice(0, 10);

export function Tracker(props: {
  view: "month" | "outstanding";
  month: string;
  closeMonth: string;
  closeYear: number;
  columns: string[];
  rows: BoardRow[];
  overdue: OverdueItem[];
  staff: { id: string; name: string }[];
  meId: string;
  isAdmin: boolean;
}) {
  const { view, month, closeMonth, closeYear, columns, rows, overdue, staff, meId, isAdmin } = props;
  const [selected, setSelected] = useState<Selected | null>(null);
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [showDone, setShowDone] = useState(false);
  const [overrideOn, setOverrideOn] = useState(false);
  const [testMsg, setTestMsg] = useState("");
  const [meFilter, setMeFilter] = useState<"all" | "todo" | "done">("all");
  const [mePick, setMePick] = useState<string | null>(null);
  const [meDate, setMeDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [meError, setMeError] = useState<string | null>(null);
  const [mePending, startMe] = useTransition();
  const router = useRouter();
  const meMin = new Date(Date.UTC(closeYear, MONTHS_IDX[closeMonth] + 1, 1)).toISOString().slice(0, 10);
  const meMax = new Date().toISOString().slice(0, 10);
  const monthEnded = meMax >= meMin;

  const nameOf = (id: string | null) => staff.find((s) => s.id === id)?.name ?? null;

  // The panel reads the live cell out of the latest props, so it updates after each save.
  const live = useMemo(() => {
    if (!selected) return null;
    if (view === "outstanding") {
      const o = overdue.find((x) => x.clientId === selected.clientId && x.field === selected.field && x.month === selected.month);
      if (o) return { cell: o.cell, setup: o.setup };
    }
    const row = rows.find((r) => r.clientId === selected.clientId);
    const t = row?.types[selected.field];
    return t && t.stateMonth === selected.month ? { cell: t.cell, setup: t.setup } : null;
  }, [selected, rows, overdue, view]);

  // ---------------------------- month view ----------------------------
  const rowDone = (r: BoardRow) =>
    Object.entries(r.types).every(([key, t]) => isComplete(TYPE_BY_KEY.get(key)!, t.setup, t.cell)) &&
    (!r.monthEnd.applies || (!!r.monthEnd.date && !!r.financialsSent.date));

  function runFinancialsSent(clientId: string, sent: boolean) {
    setMeError(null);
    startMe(async () => {
      const r = await updateFinancialsSent(clientId, closeMonth, closeYear, sent);
      if (r.error) setMeError(r.error);
      else router.refresh();
    });
  }

  function runMonthEnd(clientId: string, action: Parameters<typeof updateMonthEnd>[3]) {
    setMeError(null);
    startMe(async () => {
      const r = await updateMonthEnd(clientId, closeMonth, closeYear, action);
      if (r.error) setMeError(r.error);
      else {
        setMePick(null);
        router.refresh();
      }
    });
  }

  const visibleRows = rows
    .filter((r) => ownerFilter === "all" || r.ownerId === ownerFilter)
    .filter((r) => typeFilter === "all" || !!r.types[typeFilter])
    .filter((r) => meFilter === "all" || (r.monthEnd.applies && (meFilter === "done" ? !!r.monthEnd.date : !r.monthEnd.date)))
    .filter((r) => meFilter !== "all" || showDone || !rowDone(r));

  const totals = columns.map((key) => {
    let total = 0;
    let done = 0;
    for (const r of rows) {
      const t = r.types[key];
      if (!t) continue;
      total++;
      if (isComplete(TYPE_BY_KEY.get(key)!, t.setup, t.cell)) done++;
    }
    return { key, total, done };
  });
  const meRows = rows.filter((r) => r.monthEnd.applies);
  const meDone = meRows.filter((r) => r.monthEnd.date).length;
  const all = totals.reduce((a, t) => ({ total: a.total + t.total, done: a.done + t.done }), { total: 0, done: 0 });
  const pct = (d: number, t: number) => (t === 0 ? 100 : Math.round((d / t) * 100));
  const bar = (p: number) => (p === 100 ? "bg-emerald-500" : p > 0 ? "bg-amber-500" : "bg-red-400");

  const select = (clientId: string, clientName: string, ownerId: string | null, mo: string, field: string) =>
    setSelected({ clientId, clientName, ownerId, month: mo, field });

  return (
    <>
      {view === "month" && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {[...totals.map((t) => ({ label: shortLabel(t.key), ...t })), ...(meRows.length > 0 ? [{ label: `${closeMonth} month-end`, key: "me", total: meRows.length, done: meDone }] : []), { label: "Overall", key: "all", ...all }].map((t) => (
              <div key={t.key} className={`rounded-xl border bg-white p-3 ${t.key === "all" ? "border-slate-300" : "border-slate-200"}`}>
                <div className="truncate text-xs uppercase tracking-wide text-slate-400">{t.label}</div>
                <div className="mt-1 text-lg font-semibold text-slate-900">
                  {t.done}
                  <span className="text-sm font-normal text-slate-400">/{t.total}</span>
                  <span className="ml-2 text-xs font-normal text-slate-400">{pct(t.done, t.total)}%</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className={`h-full rounded-full ${bar(pct(t.done, t.total))}`} style={{ width: `${pct(t.done, t.total)}%` }} />
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
            <select value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5">
              <option value="all">All staff</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5">
              <option value="all">All types</option>
              {columns.map((k) => (
                <option key={k} value={k}>
                  {REMIT_BY_KEY.get(k)!.label}
                </option>
              ))}
            </select>
            <button onClick={() => setShowDone(!showDone)} className={`rounded-md border px-3 py-1.5 text-xs font-medium ${showDone ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-600"}`}>
              {showDone ? "Hide completed" : "Show completed"}
            </button>
            <select
              value={meFilter}
              onChange={(e) => setMeFilter(e.target.value as "all" | "todo" | "done")}
              title={`The ${MONTH_FULL[closeMonth]} month-end close: pick one to see only clients that have it`}
              className={`rounded-md border px-2 py-1.5 ${meFilter === "all" ? "border-slate-300" : "border-violet-600 bg-violet-50 text-violet-800"}`}
            >
              <option value="all">Month-end: all</option>
              <option value="todo">Month-end: left to do ({meRows.length - meDone})</option>
              <option value="done">Month-end: complete ({meDone})</option>
            </select>
            {isAdmin && (
              <button
                onClick={() => setOverrideOn(!overrideOn)}
                title="Lets you sign off on anything, skipping the usual restrictions"
                className={`rounded-md border px-3 py-1.5 text-xs font-bold ${overrideOn ? "border-amber-500 bg-amber-500 text-white" : "border-amber-300 text-amber-700 hover:bg-amber-50"}`}
              >
                {overrideOn ? "⚡ Override ON" : "⚡ Override"}
              </button>
            )}
            {isAdmin && (
              <button
                onClick={async () => {
                  setTestMsg("Sending…");
                  setTestMsg((await sendTestReminder()).message);
                }}
                title="Emails you your own daily reminder so you can check how it looks"
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                ✉ Send me a test reminder
              </button>
            )}
            {testMsg && <span className="text-xs text-slate-500">{testMsg}</span>}
            <span className="ml-auto text-xs text-slate-400">
              {visibleRows.length} client{visibleRows.length === 1 ? "" : "s"}
            </span>
          </div>

          {meError && <p className="text-sm text-red-600">{meError}</p>}
          <div className="max-h-[calc(100vh-13rem)] overflow-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-white shadow-[0_1px_0_0_#e2e8f0]">
                <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-4 py-3 font-medium">Client</th>
                  <th className="px-2 py-3 text-center font-medium" title="The books for the previous month, closed while working in this tab">
                    {MONTH_FULL[closeMonth]} month-end
                  </th>
                  <th className="px-2 py-3 text-center font-medium" title="Ticked once the financials have gone to the client">
                    Financials sent
                  </th>
                  {columns.map((k) => (
                    <th key={k} className="px-2 py-3 text-center font-medium">
                      {shortLabel(k)}
                    </th>
                  ))}
                  <th className="px-3 py-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 && (
                  <tr>
                    <td colSpan={columns.length + 4} className="px-4 py-10 text-center text-slate-400">
                      ✓ Nothing outstanding for {month}.
                    </td>
                  </tr>
                )}
                {visibleRows.map((r) => (
                  <tr key={r.clientId} className={`border-b border-slate-100 last:border-0 ${rowDone(r) ? "opacity-60" : ""}`}>
                    <td className="px-4 py-2">
                      <div className="font-medium text-slate-900">{r.name}</div>
                      <div className="text-xs text-slate-400">{nameOf(r.ownerId) ?? "No owner"}</div>
                    </td>
                    <td className="px-2 py-2 text-center">
                      {!r.monthEnd.applies ? (
                        <span className="text-slate-200" title="Not a close month for this client">
                          —
                        </span>
                      ) : r.monthEnd.date ? (
                        isAdmin ? (
                          <span className="inline-flex items-center gap-1">
                            <input
                              type="date"
                              min={meMin}
                              max={meMax}
                              defaultValue={r.monthEnd.date}
                              disabled={mePending}
                              onBlur={(e) => e.target.value && e.target.value !== r.monthEnd.date && runMonthEnd(r.clientId, { kind: "change", date: e.target.value })}
                              title={`Closed by ${nameOf(r.monthEnd.by) ?? "someone"}. You can change the date.`}
                              className="rounded-md border border-slate-300 px-1.5 py-1 text-xs"
                            />
                            <button disabled={mePending} onClick={() => confirm("Reopen this month-end?") && runMonthEnd(r.clientId, { kind: "clear" })} className="text-xs text-slate-400 hover:text-red-600" title="Reopen">
                              ×
                            </button>
                          </span>
                        ) : (
                          <span className="text-xs font-bold text-emerald-600" title={`Closed ${r.monthEnd.date} by ${nameOf(r.monthEnd.by) ?? "someone"}. Locked.`}>
                            ✓ {new Date(`${r.monthEnd.date}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" })}
                          </span>
                        )
                      ) : mePick === r.clientId ? (
                        <span className="inline-flex items-center gap-1">
                          <input type="date" value={meDate} min={meMin} max={meMax} onChange={(e) => setMeDate(e.target.value)} className="rounded-md border border-slate-300 px-1.5 py-1 text-xs" />
                          <button disabled={mePending} onClick={() => runMonthEnd(r.clientId, { kind: "complete", date: meDate })} className="rounded bg-emerald-600 px-2 py-1 text-xs font-medium text-white disabled:opacity-50">
                            Confirm
                          </button>
                          <button onClick={() => setMePick(null)} className="text-xs text-slate-400">
                            ×
                          </button>
                        </span>
                      ) : (
                        <button
                          disabled={!monthEnded || r.autoMonthEnd}
                          onClick={() => {
                            setMePick(r.clientId);
                            setMeDate(meMax);
                          }}
                          title={r.autoMonthEnd ? "Ticks automatically when every bookkeeping task in the Close Tracker is done" : monthEnded ? `Click to set the ${MONTH_FULL[closeMonth]} close date` : `${MONTH_FULL[closeMonth]} hasn't ended yet, so it can't be closed`}
                          className="h-5 w-5 rounded border-2 border-slate-300 hover:border-emerald-500 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:hover:border-slate-200"
                        />
                      )}
                    </td>
                    <td className="px-2 py-2 text-center">
                      {!r.monthEnd.applies ? (
                        <span className="text-slate-200">—</span>
                      ) : r.financialsSent.date ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600" title={`Sent ${r.financialsSent.date} by ${nameOf(r.financialsSent.by) ?? "someone"}`}>
                          ✓ {new Date(`${r.financialsSent.date}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" })}
                          {isAdmin && (
                            <button disabled={mePending} onClick={() => confirm("Clear financials sent?") && runFinancialsSent(r.clientId, false)} className="font-normal text-slate-400 hover:text-red-600" title="Clear">
                              ×
                            </button>
                          )}
                        </span>
                      ) : (
                        <button
                          disabled={!r.monthEnd.date || mePending}
                          onClick={() => runFinancialsSent(r.clientId, true)}
                          title={r.monthEnd.date ? "Click once the financials have been sent to the client" : "Close the month-end first"}
                          className="h-5 w-5 rounded border-2 border-slate-300 hover:border-emerald-500 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:hover:border-slate-200"
                        />
                      )}
                    </td>
                    {columns.map((k) => {
                      const t = r.types[k];
                      if (!t) {
                        return (
                          <td key={k} className="px-2 py-2 text-center text-slate-200">
                            —
                          </td>
                        );
                      }
                      const type = TYPE_BY_KEY.get(k)!;
                      const status = cellStatus(type, t.setup, t.cell);
                      return (
                        <td key={k} className="px-1.5 py-1.5">
                          <button
                            onClick={() => select(r.clientId, r.name, r.ownerId, t.stateMonth, k)}
                            className={`w-full rounded-lg border px-2 py-1.5 text-center text-xs font-medium transition hover:shadow-sm ${STATUS_STYLE[status]}`}
                          >
                            {STATUS_LABEL[status]}
                            {t.cell.nil && <span className="ml-1 rounded bg-slate-200 px-1 text-[10px] text-slate-600">NIL</span>}
                            {t.cell.clientHold && <span className="ml-1 rounded bg-violet-200 px-1 text-[10px] text-violet-800" title="Client did not pay or approve">HOLD</span>}
                            <Pills type={k} setup={t.setup} cell={t.cell} />
                          </button>
                        </td>
                      );
                    })}
                    <td className="max-w-56 px-3 py-2 text-xs text-slate-500">{r.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {view === "outstanding" && (
        <div className="max-h-[calc(100vh-13rem)] overflow-auto rounded-xl border border-slate-200 bg-white">
          {overdue.length === 0 ? (
            <div className="px-4 py-12 text-center text-slate-400">✓ All caught up. Nothing is outstanding from earlier months.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-white shadow-[0_1px_0_0_#e2e8f0]">
                <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-4 py-3 font-medium">Client</th>
                  <th className="px-3 py-3 font-medium">Month</th>
                  <th className="px-3 py-3 font-medium">Type</th>
                  <th className="px-3 py-3 font-medium">Late</th>
                  <th className="px-3 py-3 font-medium">Progress</th>
                  <th className="px-3 py-3" />
                </tr>
              </thead>
              <tbody>
                {overdue.map((o) => {
                  const type = TYPE_BY_KEY.get(o.field)!;
                  const status = cellStatus(type, o.setup, o.cell);
                  return (
                    <tr key={`${o.clientId}|${o.month}|${o.field}`} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2">
                        <div className="font-medium text-slate-900">{o.clientName}</div>
                        <div className="text-xs text-slate-400">{nameOf(o.ownerId) ?? "No owner"}</div>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{o.month}</td>
                      <td className="px-3 py-2">{type.label}</td>
                      <td className="px-3 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${o.monthsLate === 1 ? "bg-amber-100 text-amber-800" : o.monthsLate === 2 ? "bg-orange-100 text-orange-800" : "bg-red-100 text-red-800"}`}>
                          {o.monthsLate} mo late
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span className={`inline-block rounded-lg border px-2 py-1 text-xs ${STATUS_STYLE[status]}`}>
                          {STATUS_LABEL[status]}
                          {o.cell.clientHold && <span className="ml-1 rounded bg-violet-200 px-1 text-[10px] text-violet-800">HOLD</span>}
                          <Pills type={o.field} setup={o.setup} cell={o.cell} />
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button onClick={() => select(o.clientId, o.clientName, o.ownerId, o.month, o.field)} className="text-xs text-slate-500 underline hover:text-slate-900">
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {selected && live && (
        <CellPanel
          key={`${selected.clientId}|${selected.month}|${selected.field}`}
          selected={selected}
          cell={live.cell}
          setup={live.setup}
          staff={staff}
          meId={meId}
          override={isAdmin && overrideOn}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}

/** Little F / P / N / A dots showing which steps are done. */
function Pills({ type, setup, cell }: { type: string; setup: TypeSetup; cell: CellData }) {
  const t = TYPE_BY_KEY.get(type)!;
  const s = stagesFor(t, setup, cell);
  const items: [string, boolean, string][] = [];
  if (type === "ye") {
    items.push(["S", !!cell.filed, "Sent to accountant"], ["F", !!cell.paid, "Filed"], ["P", !!cell.notified, "Received & posted YEJE"]);
  } else {
    if (s.needFiled) items.push(["F", !!cell.filed, "Filed"]);
    if (s.needPaid) items.push(["P", !!cell.paid, "Paid"]);
    items.push(["N", !!cell.notified, "Client notified"]);
  }
  items.push(["A", isApprovedCell(cell), "Final approval"]);
  return (
    <span className="mt-1 flex justify-center gap-0.5">
      {items.map(([l, on, title]) => (
        <span key={l} title={title} className={`flex h-4 w-4 items-center justify-center rounded text-[9px] font-bold ${on ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-500"}`}>
          {l}
        </span>
      ))}
    </span>
  );
}

function CellPanel({
  selected,
  cell,
  setup,
  staff,
  meId,
  override,
  onClose,
}: {
  selected: Selected;
  cell: CellData;
  setup: TypeSetup;
  staff: { id: string; name: string }[];
  meId: string;
  override: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dates, setDates] = useState<Record<string, string>>({});
  const [nilConf, setNilConf] = useState(cell.nilConf);
  const [amount, setAmount] = useState(cell.amount === null ? "" : String(cell.amount));
  const [uploading, setUploading] = useState(false);

  const type = TYPE_BY_KEY.get(selected.field)!;
  const labels = stageLabels(selected.field);
  const s = stagesFor(type, setup, cell);
  const nameOf = (id: string | null) => (id ? staff.find((x) => x.id === id)?.name ?? "someone" : null);

  const isOwner = selected.ownerId === meId;
  const reviewedMyself = cell.prereviewBy === meId;
  const canWork = override || (isOwner && !reviewedMyself);
  const hasReview = !!cell.prereviewBy;
  const needsProof = s.needFiled && selected.field !== "ye" && !cell.nil && setup.weFile;

  function run(action: CellAction) {
    setError(null);
    startTransition(async () => {
      const r = await updateRemitCell(selected.clientId, selected.month, selected.field, action, override);
      if (r.error) setError(r.error);
      else router.refresh();
    });
  }

  async function upload(file: File) {
    if (file.size > 15 * 1024 * 1024) return setError("File too large (15 MB max).");
    setError(null);
    setUploading(true);
    const slug = (x: string) => x.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${selected.clientId}/${selected.field}/${selected.month}/${Date.now()}_${slug(file.name)}`;
    const { error: upError } = await createClient().storage.from("filing-proofs").upload(path, file, { contentType: file.type || "application/octet-stream" });
    setUploading(false);
    if (upError) return setError(`Upload failed: ${upError.message}`);
    run({ kind: "proof", path });
  }

  async function viewProof() {
    if (!cell.proof) return;
    const r = await proofUrl(cell.proof);
    if (r.url) window.open(r.url, "_blank");
    else setError(r.error ?? "Couldn't open that file.");
  }

  const stageRow = (stage: "filed" | "paid" | "notified", gateMsg: string | null, proofRequired: boolean) => {
    const st = cell[stage];
    return (
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 py-3">
        <div className="w-44 text-sm font-medium text-slate-700">{labels[stage]}</div>
        <div className="flex flex-1 flex-wrap items-center gap-2 text-sm">
          {st ? (
            <>
              <span className="font-semibold text-emerald-700">✓ {fmtDate(st.date)}</span>
              <span className="text-xs text-slate-400">by {nameOf(st.by) ?? "Auto-cleared"}</span>
              {proofRequired && cell.proof && (
                <button onClick={viewProof} className="text-xs text-blue-600 underline">
                  📎 View proof
                </button>
              )}
              {canWork && !cell.autoCleared && (
                <button disabled={pending} onClick={() => run({ kind: "clearStage", stage })} className="text-xs text-slate-400 hover:text-red-600">
                  Clear
                </button>
              )}
            </>
          ) : gateMsg ? (
            <span className="text-xs italic text-slate-400">{gateMsg}</span>
          ) : !canWork ? (
            <span className="text-xs italic text-slate-400">{reviewedMyself ? "You reviewed this, so someone else does the work" : "Handled by the owner"}</span>
          ) : proofRequired && !cell.proof && !override ? (
            <>
              <label className="cursor-pointer text-xs font-semibold text-blue-600 underline">
                {uploading ? "Uploading…" : "⬆ Upload proof of filing"}
                <input type="file" accept=".pdf,image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
              </label>
              <span className="text-xs italic text-slate-400">required before Filed</span>
            </>
          ) : (
            <>
              {proofRequired && (
                <>
                  {cell.proof && (
                    <button onClick={viewProof} className="text-xs text-blue-600 underline">
                      📎 View proof
                    </button>
                  )}
                  <label className="cursor-pointer text-xs text-slate-500 underline">
                    {cell.proof ? "Replace" : uploading ? "Uploading…" : "⬆ Upload proof"}
                    <input type="file" accept=".pdf,image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
                  </label>
                </>
              )}
              <input
                type="date"
                value={dates[stage] ?? todayISO()}
                onChange={(e) => setDates((d) => ({ ...d, [stage]: e.target.value }))}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              />
              <button disabled={pending} onClick={() => run({ kind: "stage", stage, date: dates[stage] ?? todayISO() })} className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50">
                Mark done
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  // Which steps appear, and the first one waits on the review.
  const gate = hasReview ? null : "Complete the review first";
  const stageRows: React.ReactNode[] = [];
  let first = true;
  if (type.key === "ye") {
    stageRows.push(stageRow("filed", first ? gate : null, false)); first = false;
    stageRows.push(stageRow("paid", null, false));
    stageRows.push(stageRow("notified", null, false));
  } else if (s.isNil) {
    stageRows.push(stageRow("notified", gate, false));
  } else {
    if (s.needFiled) { stageRows.push(stageRow("filed", first ? gate : null, true)); first = false; }
    if (s.canPay) { stageRows.push(stageRow("paid", first ? gate : null, false)); first = false; }
    stageRows.push(stageRow("notified", first ? gate : null, false));
  }

  const ready = workDone(type, setup, cell);
  const filer = cell.filed?.by ?? cell.notified?.by ?? selected.ownerId;
  const canApprove = override || (hasReview && ready && filer !== meId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{selected.clientName}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {REMIT_BY_KEY.get(selected.field)!.label} · {selected.month}
              {dueLabel(selected.field) && ` · ${dueLabel(selected.field)}`}
              {setup.wePay && <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">WE PAY</span>}
              {!setup.weFile && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">CLIENT FILES</span>}
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
            ✕
          </button>
        </div>

        {override && (
          <div className="mt-3 flex items-center justify-between rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <span>⚡ Override is on: restrictions are skipped.</span>
            {!isComplete(type, setup, cell) && (
              <button disabled={pending} onClick={() => run({ kind: "forceComplete" })} className="rounded bg-amber-500 px-2.5 py-1 font-semibold text-white hover:bg-amber-600 disabled:opacity-50">
                ⚡ Force complete
              </button>
            )}
          </div>
        )}
        {cell.autoCleared && (
          <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
            This was closed out by the old dashboard&apos;s bulk backlog clear, so it counts as complete.
            {override && (
              <button disabled={pending} onClick={() => run({ kind: "clearApproval" })} className="ml-2 underline">
                Reopen it
              </button>
            )}
          </p>
        )}
        {cell.note && <p className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{cell.note}</p>}

        <div className="mt-4 flex items-center gap-3 text-sm">
          <span className="text-xs uppercase tracking-wide text-slate-400">Amount owing</span>
          <span className="text-slate-400">$</span>
          <input
            type="number"
            min="0"
            step="0.01"
            value={amount}
            readOnly={!canWork}
            onChange={(e) => setAmount(e.target.value)}
            onBlur={() => canWork && run({ kind: "amount", amount: amount === "" ? null : Number(amount) })}
            placeholder="0.00"
            className="w-32 rounded-md border border-slate-300 px-2 py-1 text-sm read-only:bg-slate-50"
          />
        </div>

        {selected.field === "etd" && (
          <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <label className="flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={cell.nil}
                disabled={!canWork || pending}
                onChange={(e) => run({ kind: "nil", on: e.target.checked, conf: nilConf })}
                className="h-4 w-4 accent-slate-900"
              />
              NIL return (filed by phone)
            </label>
            {cell.nil && (
              <input
                value={nilConf}
                disabled={!canWork}
                onChange={(e) => setNilConf(e.target.value)}
                onBlur={() => run({ kind: "nil", on: true, conf: nilConf })}
                placeholder="Confirmation #"
                className="mt-2 w-48 rounded-md border border-slate-300 px-2 py-1 text-sm"
              />
            )}
          </div>
        )}

        <label className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${cell.clientHold ? "bg-violet-50 text-violet-900" : "bg-slate-50 text-slate-700"}`}>
          <input
            type="checkbox"
            checked={cell.clientHold}
            disabled={pending}
            onChange={(e) => run({ kind: "hold", on: e.target.checked })}
            className="mt-0.5 h-4 w-4 accent-violet-600"
          />
          <span>
            Client did not pay or approve
            <span className="block text-xs text-slate-400">Keeps this open, but stops it appearing in the daily reminder emails. Untick it when the client comes through.</span>
          </span>
        </label>

        <div className="mt-3">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 py-3">
            <div className="w-44 text-sm font-medium text-slate-700">Review</div>
            <div className="flex flex-1 flex-wrap items-center gap-2 text-sm">
              {cell.prereviewBy ? (
                <>
                  <span className="font-semibold text-emerald-700">✓ Reviewed</span>
                  <span className="text-xs text-slate-400">by {nameOf(cell.prereviewBy)}</span>
                  {(override || cell.prereviewBy === meId) && (
                    <button disabled={pending} onClick={() => run({ kind: "clearPrereview" })} className="text-xs text-slate-400 hover:text-red-600">
                      Clear
                    </button>
                  )}
                </>
              ) : (
                <button disabled={pending} onClick={() => run({ kind: "prereview" })} className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50">
                  Mark reviewed
                </button>
              )}
            </div>
          </div>
          {stageRows}
          <div className="flex flex-wrap items-center gap-3 py-3">
            <div className="w-44 text-sm font-medium text-slate-700">Final approval</div>
            <div className="flex flex-1 flex-wrap items-center gap-2 text-sm">
              {cell.approvedBy ? (
                <>
                  <span className="font-semibold text-emerald-700">✓ Approved</span>
                  <span className="text-xs text-slate-400">by {nameOf(cell.approvedBy)}</span>
                  {(override || cell.approvedBy === meId) && (
                    <button disabled={pending} onClick={() => run({ kind: "clearApproval" })} className="text-xs text-slate-400 hover:text-red-600">
                      Clear
                    </button>
                  )}
                </>
              ) : cell.autoCleared ? (
                <span className="text-xs text-slate-400">Auto-cleared</span>
              ) : !ready && !override ? (
                <span className="text-xs italic text-slate-400">Finish the steps above first</span>
              ) : canApprove ? (
                <button disabled={pending} onClick={() => run({ kind: "approve" })} className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
                  Approve
                </button>
              ) : (
                <span className="text-xs italic text-slate-400">Waiting for approval from another team member</span>
              )}
            </div>
          </div>
        </div>

        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        {needsProof && !cell.proof && !override && <p className="mt-1 text-xs text-slate-400">Proof of filing is required before this can be marked Filed.</p>}
      </div>
    </div>
  );
}
