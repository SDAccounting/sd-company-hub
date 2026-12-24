"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { logTime, deleteRow } from "./actions";
import { StaffPicker } from "./staff-picker";
import { isTimeOffName, type WeekDay } from "@/lib/timesheet";
import { SignoffPanel, type SignoffInfo } from "./signoff-panel";

const MIN_NOTE = 5;

interface EntryFromServer {
  id: string;
  client_id: string | null;
  category_id: string | null;
  engagement_id: string | null;
  entry_date: string;
  hours: number;
  note: string | null;
}

interface Option {
  id: string;
  name: string;
  active?: boolean;
}

interface GridRow {
  key: string; // `${clientId}|${categoryId}|${engagementId}`
  clientId: string | null;
  categoryId: string | null;
  engagementId: string | null;
  clientName: string;
  categoryName: string;
  engagementLabel: string | null;
  hours: (number | null)[]; // per day, Mon..Sun
  notes: (string | null)[];
}

function rowKey(clientId: string | null, categoryId: string | null, engagementId: string | null) {
  return `${clientId ?? "none"}|${categoryId ?? "none"}|${engagementId ?? "none"}`;
}

function sortRows(rows: GridRow[]) {
  return [...rows].sort((a, b) => a.clientName.localeCompare(b.clientName));
}

function buildRows(
  entries: EntryFromServer[],
  days: WeekDay[],
  clientNames: Map<string, string>,
  categoryNames: Map<string, string>,
  engagementLabels: Record<string, string>,
): GridRow[] {
  const byKey = new Map<string, GridRow>();
  for (const e of entries) {
    const key = rowKey(e.client_id, e.category_id, e.engagement_id);
    let row = byKey.get(key);
    if (!row) {
      row = {
        key,
        clientId: e.client_id,
        categoryId: e.category_id,
        engagementId: e.engagement_id,
        clientName: e.client_id ? clientNames.get(e.client_id) ?? "Unknown client" : e.category_id && isTimeOffName(categoryNames.get(e.category_id)) ? "Vacation / time off" : "Internal / Admin",
        categoryName: e.category_id ? categoryNames.get(e.category_id) ?? "—" : "—",
        engagementLabel: e.engagement_id ? engagementLabels[e.engagement_id] ?? "Cleanup engagement" : null,
        hours: days.map(() => null),
        notes: days.map(() => null),
      };
      byKey.set(key, row);
    }
    const dayIndex = days.findIndex((d) => d.date === e.entry_date);
    if (dayIndex >= 0) {
      row.hours[dayIndex] = e.hours > 0 ? e.hours : null;
      row.notes[dayIndex] = e.note;
    }
  }
  return sortRows([...byKey.values()]);
}

export function TimesheetGrid({
  monday,
  prevWeekHref,
  nextWeekHref,
  weekLabel,
  days,
  clients,
  categories,
  entries,
  todayIso,
  canSeeReport,
  locks,
  engagementLabels,
  viewingName,
  editingStaffId,
  staffOptions,
  selectedStaffId,
  holidays,
  signoff,
}: {
  holidays: Record<string, string>;
  signoff: SignoffInfo;
  monday: string;
  prevWeekHref: string;
  nextWeekHref: string;
  weekLabel: string;
  days: WeekDay[];
  clients: Option[];
  categories: Option[];
  entries: EntryFromServer[];
  todayIso: string;
  canSeeReport: boolean;
  locks: { start: string; end: string }[];
  engagementLabels: Record<string, string>;
  viewingName: string | null;
  /** Set when an admin is editing someone else's timesheet. */
  editingStaffId: string | null;
  staffOptions: { id: string; name: string; active: boolean }[] | null;
  selectedStaffId: string;
}) {
  const readOnly = viewingName !== null && editingStaffId === null;
  const forStaffId = editingStaffId;
  const [, startTransition] = useTransition();
  const clientNames = useMemo(() => new Map(clients.map((c) => [c.id, c.name])), [clients]);
  const categoryNames = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);

  const [rows, setRows] = useState<GridRow[]>(() => buildRows(entries, days, clientNames, categoryNames, engagementLabels));
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [quickClientId, setQuickClientId] = useState("");
  const [quickCategoryId, setQuickCategoryId] = useState("");
  const [quickNote, setQuickNote] = useState("");
  const [quickHours, setQuickHours] = useState("");
  const [error, setError] = useState<string | null>(null);

  const signed = signoff.signedAt !== null;
  const lockedDays = days.map(
    (d) =>
      locks.some((l) => d.date >= l.start && d.date <= l.end) ||
      (signed && d.date >= signoff.start && d.date <= signoff.end),
  );
  const holidayDays = days.map((d) => holidays[d.date] ?? null);
  // A day you can't enter time on: closed pay period, signed off, or a statutory holiday.
  const blockedDays = days.map((_, i) => lockedDays[i] || holidayDays[i] !== null);
  const anyLocked = lockedDays.some(Boolean);

  const todayIndex = days.findIndex((d) => d.date === todayIso);
  const preferredIndex = todayIndex >= 0 ? todayIndex : 0;
  const defaultDayIndex = !blockedDays[preferredIndex] ? preferredIndex : blockedDays.findIndex((l) => !l);
  const [quickDate, setQuickDate] = useState(defaultDayIndex >= 0 ? days[defaultDayIndex].date : days[0].date);

  function persist(action: () => Promise<{ error?: string }>, revert: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) {
        setError(result.error);
        revert();
      }
    });
  }

  function addRow() {
    if (!quickClientId) return setError("Pick a client first.");
    const isTimeOff = quickClientId === "timeoff";
    const timeOffCat = categories.find((c) => c.active !== false && isTimeOffName(c.name));
    if (isTimeOff && !timeOffCat) return setError("Time off isn't set up yet — ask an admin.");
    const dayIndex = days.findIndex((d) => d.date === quickDate);
    if (dayIndex < 0) return setError("Pick a date inside the week you're viewing.");
    if (holidayDays[dayIndex]) return setError(`${quickDate} is a statutory holiday (${holidayDays[dayIndex]}).`);
    if (lockedDays[dayIndex]) return setError("That day is in a closed or signed-off pay period.");
    const hoursNum = Number(quickHours);
    if (!Number.isFinite(hoursNum) || hoursNum <= 0) return setError("Enter the hours worked.");
    const note = isTimeOff ? quickNote.trim() || "Vacation / time off" : quickNote.trim();
    if (!isTimeOff && note.length < MIN_NOTE) return setError(`Tell us what you worked on (at least ${MIN_NOTE} characters).`);

    const clientId = quickClientId === "internal" || isTimeOff ? null : quickClientId;
    const categoryId = isTimeOff ? timeOffCat!.id : quickCategoryId || null;
    const key = rowKey(clientId, categoryId, null);
    const existing = rows.find((r) => r.key === key);
    // Adding to a cell that already has time adds to it, and keeps the earlier note.
    const priorHours = existing?.hours[dayIndex] ?? 0;
    const priorNote = existing?.notes[dayIndex] ?? null;
    const totalHours = priorHours + hoursNum;
    const mergedNote = priorNote ? `${priorNote}; ${note}` : note;

    setError(null);
    setRows((prev) => {
      const patch = (r: GridRow): GridRow => ({
        ...r,
        hours: r.hours.map((h, i) => (i === dayIndex ? totalHours : h)),
        notes: r.notes.map((n, i) => (i === dayIndex ? mergedNote : n)),
      });
      if (existing) return prev.map((r) => (r.key === key ? patch(r) : r));
      return sortRows([
        ...prev,
        patch({
          key,
          clientId,
          categoryId,
          engagementId: null,
          clientName: clientId ? clientNames.get(clientId) ?? "Unknown client" : isTimeOff ? "Vacation / time off" : "Internal / Admin",
          categoryName: categoryId ? categoryNames.get(categoryId) ?? "—" : "—",
          engagementLabel: null,
          hours: days.map(() => null),
          notes: days.map(() => null),
        }),
      ]);
    });

    persist(
      () =>
        logTime({
          clientId,
          categoryId,
          entryDate: quickDate,
          hours: totalHours,
          note: mergedNote,
          forStaffId,
        }),
      () => {
        setRows((prev) =>
          existing
            ? prev.map((r) =>
                r.key === key
                  ? {
                      ...r,
                      hours: r.hours.map((h, i) => (i === dayIndex ? existing.hours[dayIndex] : h)),
                      notes: r.notes.map((n, i) => (i === dayIndex ? priorNote : n)),
                    }
                  : r,
              )
            : prev.filter((r) => r.key !== key),
        );
      },
    );

    setQuickClientId("");
    setQuickCategoryId("");
    setQuickHours("");
    setQuickNote("");
  }

  function editHours(row: GridRow, dayIndex: number, value: string) {
    const parsed = value === "" ? 0 : Number(value);
    const hours = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    const previous = row.hours[dayIndex];
    if ((previous ?? 0) === hours) return;

    setRows((prev) =>
      prev.map((r) =>
        r.key === row.key
          ? { ...r, hours: r.hours.map((h, i) => (i === dayIndex ? (hours > 0 ? hours : null) : h)) }
          : r,
      ),
    );
    persist(
      () =>
        logTime({
          clientId: row.clientId,
          categoryId: row.categoryId,
          engagementId: row.engagementId,
          entryDate: days[dayIndex].date,
          hours,
          forStaffId,
        }),
      () =>
        setRows((prev) =>
          prev.map((r) =>
            r.key === row.key ? { ...r, hours: r.hours.map((h, i) => (i === dayIndex ? previous : h)) } : r,
          ),
        ),
    );
  }

  function editNote(row: GridRow, dayIndex: number, value: string) {
    const previous = row.notes[dayIndex];
    const next = value.trim() || null;
    if ((previous ?? null) === next) return;
    if (!next || next.length < MIN_NOTE) {
      setError(`Tell us what you worked on (at least ${MIN_NOTE} characters).`);
      return;
    }

    setRows((prev) =>
      prev.map((r) => (r.key === row.key ? { ...r, notes: r.notes.map((n, i) => (i === dayIndex ? next : n)) } : r)),
    );
    persist(
      () =>
        logTime({
          clientId: row.clientId,
          categoryId: row.categoryId,
          engagementId: row.engagementId,
          entryDate: days[dayIndex].date,
          note: next,
          forStaffId,
        }),
      () =>
        setRows((prev) =>
          prev.map((r) => (r.key === row.key ? { ...r, notes: r.notes.map((n, i) => (i === dayIndex ? previous : n)) } : r)),
        ),
    );
  }

  function removeRow(row: GridRow) {
    if (!confirm(`Remove ${row.clientName} / ${row.categoryName} from this week? This deletes the logged hours.`)) {
      return;
    }
    setRows((prev) => prev.filter((r) => r.key !== row.key));
    persist(
      () => deleteRow(row.clientId, row.categoryId, row.engagementId, monday, forStaffId),
      () => setRows((prev) => sortRows([...prev, row])),
    );
  }

  function rowTotal(row: GridRow) {
    return row.hours.reduce((sum: number, h) => sum + (h ?? 0), 0);
  }

  function dayTotal(dayIndex: number) {
    return rows.reduce((sum, row) => sum + (row.hours[dayIndex] ?? 0), 0);
  }

  const grandTotal = rows.reduce((sum, row) => sum + rowTotal(row), 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            {viewingName ? `${viewingName}'s Timesheet` : "My Timesheet"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {readOnly
              ? "View only. Switch back to \"My timesheet\" to enter your own hours."
              : editingStaffId
                ? `You're editing ${viewingName}'s hours as an admin. Entries save as you type.`
                : "Only you (and admins) can see your hours. Entries save as you type."}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {staffOptions && (
            <StaffPicker options={staffOptions} selectedId={selectedStaffId} monday={monday} />
          )}
          {canSeeReport && (
            <Link href="/timesheet/report" className="text-sm text-slate-500 hover:text-slate-700">
              Report →
            </Link>
          )}
          <Link
            href={prevWeekHref}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-600 hover:bg-slate-50"
          >
            ←
          </Link>
          <span className="text-sm font-medium text-slate-700">{weekLabel}</span>
          <Link
            href={nextWeekHref}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-600 hover:bg-slate-50"
          >
            →
          </Link>
        </div>
      </div>

      {anyLocked && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          🔒 {lockedDays.every(Boolean) ? "This whole week is" : "Days marked 🔒 are"} in a closed or signed-off pay
          period and can no longer be changed. Ask an admin if something needs correcting.
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          Couldn&apos;t save that change: {error}
        </div>
      )}

      {!readOnly && (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Add a client to this week</h2>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <select
            value={quickClientId}
            onChange={(e) => setQuickClientId(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:w-56"
          >
            <option value="">Pick a client…</option>
            <option value="internal">Internal / Admin</option>
            <option value="timeoff">Vacation / time off</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={quickClientId === "timeoff" ? "" : quickCategoryId}
            disabled={quickClientId === "timeoff"}
            onChange={(e) => setQuickCategoryId(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:w-52"
          >
            <option value="">Category…</option>
            {categories.filter((c) => c.active !== false && !isTimeOffName(c.name)).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={quickDate}
            min={days[0].date}
            max={days[6].date}
            onChange={(e) => setQuickDate(e.target.value)}
            title="Date worked"
            className="rounded-md border border-slate-300 px-2 py-2 text-sm sm:w-36"
          />
          <input
            type="number"
            step="0.25"
            min="0.25"
            max="24"
            value={quickHours}
            onChange={(e) => setQuickHours(e.target.value)}
            placeholder="Hours"
            title="Hours worked"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:w-24"
          />
          <textarea
            value={quickNote}
            onChange={(e) => setQuickNote(e.target.value)}
            placeholder={quickClientId === "timeoff" ? "Note (optional)" : "What did you work on?"}
            rows={1}
            required={quickClientId !== "timeoff"}
            minLength={quickClientId === "timeoff" ? undefined : MIN_NOTE}
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            onClick={addRow}
            disabled={defaultDayIndex < 0}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-medium">Client</th>
              <th className="px-2 py-3 font-medium">Category</th>
              {days.map((d, i) => (
                <th
                  key={d.label}
                  title={holidayDays[i] ?? undefined}
                  className={`px-2 py-3 text-center font-medium ${holidayDays[i] ? "bg-rose-50 text-rose-500" : ""}`}
                >
                  {d.label}
                  <div className="font-normal normal-case text-slate-300">
                    {d.dayOfMonth}
                    {lockedDays[i] && " 🔒"}
                    {holidayDays[i] && " 🎉"}
                  </div>
                  {holidayDays[i] && <div className="text-[10px] font-normal normal-case leading-tight text-rose-400">{holidayDays[i]}</div>}
                </th>
              ))}
              <th className="px-3 py-3 text-right font-medium">Total</th>
              <th className="w-16 px-2 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const noteCount = row.notes.filter(Boolean).length;
              return (
                <Fragment key={row.key}>
                  <tr className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-2 font-medium text-slate-900">{row.clientName}</td>
                    <td className="px-2 py-2 text-xs text-slate-600">
                      {row.categoryName}
                      {row.engagementLabel && <div className="text-slate-400">{row.engagementLabel}</div>}
                    </td>
                    {row.hours.map((h, i) => (
                      <td key={`${i}-${h ?? ""}`} className="px-1 py-2">
                        <input
                          type="number"
                          step="0.25"
                          min="0"
                          defaultValue={h ?? ""}
                          disabled={blockedDays[i] || readOnly}
                          onBlur={(e) => editHours(row, i, e.target.value)}
                          placeholder="—"
                          className="w-14 rounded-md border border-slate-200 px-1.5 py-1 text-center text-sm disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right font-medium text-slate-900">{rowTotal(row)}</td>
                    <td className="px-2 py-2 text-center">
                      <button
                        onClick={() => setExpandedKey(expandedKey === row.key ? null : row.key)}
                        title={noteCount ? `${noteCount} note(s)` : "No notes"}
                        className={`rounded-full px-1.5 py-0.5 text-xs ${
                          noteCount
                            ? "bg-amber-100 text-amber-700 hover:bg-amber-200"
                            : "text-slate-300 hover:text-slate-500"
                        }`}
                      >
                        📝{noteCount > 0 && ` ${noteCount}`}
                      </button>
                      <button
                        onClick={() => removeRow(row)}
                        hidden={readOnly}
                        disabled={anyLocked}
                        title={anyLocked ? "Can't remove — part of this week is locked" : "Remove this row"}
                        className="ml-1 text-xs text-slate-300 hover:text-red-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-slate-300"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                  {expandedKey === row.key && (
                    <tr className="bg-slate-50">
                      <td colSpan={days.length + 3} className="px-6 py-3">
                        {noteCount > 0 ? (
                          <ul className="space-y-1.5 text-sm">
                            {row.notes.map(
                              (n, i) =>
                                n && (
                                  <li key={i}>
                                    <span className="font-medium text-slate-500">
                                      {days[i].label} {days[i].dayOfMonth}:
                                    </span>{" "}
                                    <span className="text-slate-700">{n}</span>
                                  </li>
                                ),
                            )}
                          </ul>
                        ) : (
                          <p className="text-sm text-slate-400">No notes yet for {row.clientName} this week.</p>
                        )}
                        {!readOnly && defaultDayIndex >= 0 && (
                          <textarea
                            key={`${row.key}-${row.notes[defaultDayIndex] ?? ""}`}
                            defaultValue={row.notes[defaultDayIndex] ?? ""}
                            onBlur={(e) => editNote(row, defaultDayIndex, e.target.value)}
                            placeholder={`Add a note for ${row.clientName} on ${days[defaultDayIndex].label} ${days[defaultDayIndex].dayOfMonth}…`}
                            rows={2}
                            className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                          />
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={days.length + 3} className="px-4 py-6 text-sm text-slate-400">
                  Nothing logged this week yet — add a client above to get started.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 bg-slate-50 text-sm font-semibold text-slate-900">
              <td colSpan={2} className="px-4 py-2">
                Daily total
              </td>
              {days.map((_, i) => (
                <td key={i} className="px-1 py-2 text-center">
                  {dayTotal(i) || "—"}
                </td>
              ))}
              <td className="px-3 py-2 text-right">{grandTotal}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <SignoffPanel info={signoff} readOnly={viewingName !== null} name={viewingName} />
    </div>
  );
}
