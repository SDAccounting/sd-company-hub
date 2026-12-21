"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveRemitSchedule } from "./remit-actions";
import { MONTHS, PRESETS, REMIT_BY_KEY, REMIT_TYPES, frequencyLabel, sortMonths, type MonthEndSetup, type RemitType, type ScheduleRow } from "@/lib/remit";

interface Props {
  clientId: string;
  rows: ScheduleRow[];
  ownerStaffId: string | null;
  contactFirst: string;
  notes: string;
  monthEnd: MonthEndSetup;
  staff: { id: string; name: string }[];
  /** Open straight into the editor (used by the tracker's Settings tab). */
  startEditing?: boolean;
  /** Called after Save or Cancel, e.g. to close a modal. */
  onClose?: () => void;
}

const inputCls = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none";

export function RemitSchedule(props: Props) {
  const router = useRouter();
  const [editing, setEditing] = useState(props.startEditing ?? false);
  const [rows, setRows] = useState<ScheduleRow[]>(props.rows);
  const [owner, setOwner] = useState(props.ownerStaffId ?? "");
  const [contactFirst, setContactFirst] = useState(props.contactFirst);
  const [notes, setNotes] = useState(props.notes);
  const [monthEnd, setMonthEnd] = useState<MonthEndSetup>(props.monthEnd);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const staffName = (id: string | null) => props.staff.find((s) => s.id === id)?.name ?? null;
  const patch = (key: string, p: Partial<ScheduleRow>) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const rowOf = (key: string) => rows.find((r) => r.key === key)!;

  function cancel() {
    setRows(props.rows);
    setOwner(props.ownerStaffId ?? "");
    setContactFirst(props.contactFirst);
    setNotes(props.notes);
    setMonthEnd(props.monthEnd);
    setError(null);
    setEditing(false);
    props.onClose?.();
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await saveRemitSchedule(props.clientId, { ownerStaffId: owner || null, contactFirst, notes, rows, monthEnd });
      if (result.error) setError(result.error);
      else {
        setEditing(false);
        router.refresh();
        props.onClose?.();
      }
    });
  }

  // ---------------------------- read-only view ----------------------------
  if (!editing) {
    const active = REMIT_TYPES.map((t) => ({ t, r: props.rows.find((r) => r.key === t.key)! })).filter(({ r }) => r.months.length > 0);
    return (
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="text-sm text-slate-500">
            Owner: <span className="font-medium text-slate-900">{staffName(props.ownerStaffId) ?? "—"}</span>
            {props.contactFirst && <> · Contact first name: <span className="text-slate-900">{props.contactFirst}</span></>}
            {" · "}Month-end close:{" "}
            <span className="text-slate-900">
              {props.monthEnd.freq === "none"
                ? "not tracked"
                : props.monthEnd.freq === "annual"
                  ? `annual (${props.monthEnd.annualMonth})`
                  : props.monthEnd.freq === "quarterly"
                    ? `quarterly (${["Jan/Apr/Jul/Oct", "Feb/May/Aug/Nov", "Mar/Jun/Sep/Dec"][props.monthEnd.anchor]})`
                    : "monthly"}
            </span>
          </div>
          <button onClick={() => setEditing(true)} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
            Edit schedule
          </button>
        </div>
        {active.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">No remittances scheduled yet. Click Edit schedule to set them up.</p>
        ) : (
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
                <th className="py-2 pr-4 font-medium">Type</th>
                <th className="py-2 pr-4 font-medium">Frequency</th>
                <th className="py-2 pr-4 font-medium">Months</th>
                <th className="py-2 pr-4 font-medium">Who pays / files</th>
                <th className="py-2 font-medium">Account #</th>
              </tr>
            </thead>
            <tbody>
              {active.map(({ t, r }) => (
                <tr key={t.key} className="border-b border-slate-50 last:border-0">
                  <td className="py-2 pr-4 font-medium text-slate-900">{t.label}</td>
                  <td className="py-2 pr-4 text-slate-500">{t.kind === "january" ? "Annual" : frequencyLabel(r.months)}</td>
                  <td className="py-2 pr-4 font-mono text-xs text-slate-500">{t.kind === "january" ? "Jan" : r.months.join(", ")}</td>
                  <td className="py-2 pr-4">
                    {t.canPay ? (
                      <>
                        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${r.wePay ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-500"}`}>
                          {r.wePay ? "WE PAY" : "FILE ONLY"}
                        </span>
                        {!r.weFile && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">CLIENT FILES</span>}
                      </>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="py-2 text-slate-500">{r.accountNumber || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {props.notes && <p className="mt-4 whitespace-pre-wrap rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">{props.notes}</p>}
      </div>
    );
  }

  // ------------------------------- editor -------------------------------
  const renderSection = (t: RemitType) => {
    const r = rowOf(t.key);
    if (t.kind === "january") return null;
    return (
      <div key={t.key} className="rounded-lg border border-slate-200 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900">{t.label}</h3>
          {t.canPay && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => patch(t.key, { wePay: !r.wePay })}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${r.wePay ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600"}`}
              >
                {r.wePay ? "We pay" : "File only"}
              </button>
              <button
                type="button"
                onClick={() => patch(t.key, { weFile: !r.weFile })}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${r.weFile ? "bg-slate-100 text-slate-600" : "bg-amber-500 text-white"}`}
              >
                {r.weFile ? "We file" : "Client files"}
              </button>
            </div>
          )}
        </div>

        {t.kind === "single" ? (
          <div className="mt-2">
            <select
              value={r.months[0] ?? ""}
              onChange={(e) => patch(t.key, { months: e.target.value ? [e.target.value] : [] })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">None</option>
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {[["none", "None"], ["annual", "Annual"], ["quarterly", "Quarterly"], ["monthly", "Monthly"]].map(([k, label]) => {
                const months = k === "none" ? [] : PRESETS[k];
                const on = r.months.length === months.length && (k === "none" || months.every((m) => r.months.includes(m)));
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => patch(t.key, { months })}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium ${on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
                  >
                    {label}
                  </button>
                );
              })}
              <span className="ml-1 text-[11px] text-slate-400">or pick months</span>
            </div>
            <div className="mt-2 grid grid-cols-6 gap-1.5 sm:grid-cols-12">
              {MONTHS.map((m) => {
                const on = r.months.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => patch(t.key, { months: sortMonths(on ? r.months.filter((x) => x !== m) : [...r.months, m]) })}
                    className={`rounded-md border py-1 text-xs ${on ? "border-blue-600 bg-blue-600 font-semibold text-white" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {r.months.length > 0 && (
          <input
            value={r.accountNumber}
            onChange={(e) => patch(t.key, { accountNumber: e.target.value })}
            placeholder="Account number (optional)"
            className="mt-2 w-full rounded-md border border-slate-200 px-3 py-1.5 text-xs sm:w-72"
          />
        )}
      </div>
    );
  };

  // Source deductions (ETD) are picked as one choice: once a month (the 15th), or twice a month (the 10th and
  // the 25th). Twice a month is two separate schedules, so each payment gets its own tick-offs on the tracker.
  const ETD_KEYS = ["etd", "etd_10", "etd_b"];
  const etdOn = { etd: rowOf("etd").months.length > 0, etd_10: rowOf("etd_10").months.length > 0, etd_b: rowOf("etd_b").months.length > 0 };
  const etdMode: "none" | "15" | "10_25" | "25" | "mixed" =
    !etdOn.etd && !etdOn.etd_10 && !etdOn.etd_b ? "none"
    : etdOn.etd && !etdOn.etd_10 && !etdOn.etd_b ? "15"
    : !etdOn.etd && etdOn.etd_10 && etdOn.etd_b ? "10_25"
    : !etdOn.etd && !etdOn.etd_10 && etdOn.etd_b ? "25"
    : "mixed";
  const setEtdMode = (mode: "none" | "15" | "10_25" | "25") => {
    const wanted = mode === "15" ? ["etd"] : mode === "10_25" ? ["etd_10", "etd_b"] : mode === "25" ? ["etd_b"] : [];
    // Carry over what is already set up (months, who pays and files, account number) from whichever ETD schedule is on.
    const from = ETD_KEYS.map((k) => rowOf(k)).find((r) => r.months.length > 0);
    setRows((prev) =>
      prev.map((r) => {
        if (!ETD_KEYS.includes(r.key)) return r;
        if (!wanted.includes(r.key)) return { ...r, months: [] };
        if (r.months.length > 0) return r;
        return { ...r, months: from ? [...from.months] : [...PRESETS.monthly], wePay: from ? from.wePay : r.wePay, weFile: from ? from.weFile : r.weFile, accountNumber: from ? from.accountNumber : r.accountNumber };
      }),
    );
  };
  const etdChoices = [["none", "None"], ["15", "15th (once a month)"], ["10_25", "10th and 25th (twice a month)"], ["25", "25th only"]] as const;
  const renderEtd = () => (
    <div className="rounded-lg border border-slate-200 p-3">
      <h3 className="text-sm font-semibold text-slate-900">Source deductions (ETD)</h3>
      <p className="mt-0.5 text-xs text-slate-400">When the client remits payroll deductions. Twice a month is two separate payments, each ticked off on its own on the tracker.</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {etdChoices.map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setEtdMode(k)}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium ${etdMode === k ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {etdMode === "mixed" && <p className="mt-2 text-xs text-amber-700">This client has an unusual ETD setup (more than one of the 15th, 10th and 25th). Pick the right option above to tidy it.</p>}
      <div className="mt-3 space-y-3">{ETD_KEYS.filter((k) => etdOn[k as keyof typeof etdOn]).map((k) => renderSection(REMIT_BY_KEY.get(k)!))}</div>
    </div>
  );

  const main = REMIT_TYPES.filter((t) => !t.other && !ETD_KEYS.includes(t.key));
  const others = REMIT_TYPES.filter((t) => t.other && !ETD_KEYS.includes(t.key));
  const isOn = (t: RemitType) => rowOf(t.key).months.length > 0;
  const toggleOther = (t: RemitType, on: boolean) =>
    patch(t.key, { months: on ? (t.kind === "january" ? ["Jan"] : PRESETS.quarterly) : [] });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="text-xs uppercase tracking-wide text-slate-400">Owner (does the work)</span>
          <select value={owner} onChange={(e) => setOwner(e.target.value)} className={inputCls}>
            <option value="">Not set</option>
            {owner && !props.staff.some((s) => s.id === owner) && <option value={owner}>Assigned (hidden)</option>}
            {props.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block sm:col-span-2">
          <span className="text-xs uppercase tracking-wide text-slate-400">Contact first name (for client emails)</span>
          <input value={contactFirst} onChange={(e) => setContactFirst(e.target.value)} className={inputCls} />
        </label>
      </div>

      {renderEtd()}

      {main.map((t) => renderSection(t))}

      <div className="rounded-lg border border-slate-200 p-3">
        <h3 className="text-sm font-semibold text-slate-900">Other applicable items</h3>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          {others.map((t) => (
            <label key={t.key} className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={isOn(t)}
                onChange={(e) => toggleOther(t, e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-slate-900"
              />
              {t.label}
            </label>
          ))}
        </div>
        <div className="mt-3 space-y-3">
          {others.filter((t) => isOn(t) && t.kind !== "january").map((t) => renderSection(t))}
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 p-3">
        <h3 className="text-sm font-semibold text-slate-900">Month-end close</h3>
        <p className="mt-0.5 text-xs text-slate-400">The checkbox on the tracker for closing the previous month&apos;s books.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {([["none", "Not tracked"], ["monthly", "Monthly"], ["quarterly", "Quarterly"], ["annual", "Annual"]] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setMonthEnd({ ...monthEnd, freq: k, annualMonth: k === "annual" && !monthEnd.annualMonth ? "Dec" : monthEnd.annualMonth })}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium ${monthEnd.freq === k ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
            >
              {label}
            </button>
          ))}
          {monthEnd.freq === "quarterly" && (
            <select value={monthEnd.anchor} onChange={(e) => setMonthEnd({ ...monthEnd, anchor: Number(e.target.value) })} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
              <option value={0}>Closes Jan / Apr / Jul / Oct</option>
              <option value={1}>Closes Feb / May / Aug / Nov</option>
              <option value={2}>Closes Mar / Jun / Sep / Dec</option>
            </select>
          )}
          {monthEnd.freq === "annual" && (
            <select value={monthEnd.annualMonth} onChange={(e) => setMonthEnd({ ...monthEnd, annualMonth: e.target.value })} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  Closes {m}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <label className="block">
        <span className="text-xs uppercase tracking-wide text-slate-400">Remittance notes</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={inputCls} />
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-3">
        <button onClick={save} disabled={pending} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
          {pending ? "Saving…" : "Save schedule"}
        </button>
        <button onClick={cancel} disabled={pending} className="text-sm text-slate-500 hover:text-slate-900">
          Cancel
        </button>
      </div>
    </div>
  );
}
