"use client";

import { useState, useTransition } from "react";
import { saveWorkSchedule } from "./actions";

const DAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
] as const;

export function ScheduleRow({ staffId, name, weeklyHours, workdays }: { staffId: string; name: string; weeklyHours: number; workdays: number[] }) {
  const [hours, setHours] = useState(String(weeklyHours));
  const [days, setDays] = useState<number[]>(workdays);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const perDay = days.length ? Number(hours) / days.length : 0;

  return (
    <li className="flex flex-wrap items-center gap-4 px-4 py-3">
      <div className="w-40 text-sm font-medium text-slate-900">{name}</div>
      <label className="flex items-center gap-2 text-xs text-slate-500">
        Hours a week
        <input type="number" min={0} max={80} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} className="w-20 rounded-md border border-slate-300 px-2 py-1 text-sm" />
      </label>
      <div className="flex gap-1">
        {DAYS.map(([n, label]) => {
          const on = days.includes(n);
          return (
            <button
              key={n}
              type="button"
              onClick={() => setDays(on ? days.filter((d) => d !== n) : [...days, n])}
              className={`rounded-md border px-2 py-1 text-xs font-medium ${on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-400 hover:bg-slate-50"}`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <span className="text-xs text-slate-400">{perDay ? `${perDay.toFixed(2).replace(/\.00$/, "")} h a day` : ""}</span>
      <button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const r = await saveWorkSchedule(staffId, Number(hours), days);
            setMsg(r.error ?? "Saved");
          })
        }
        className="rounded-md bg-slate-900 px-3 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        Save
      </button>
      {msg && <span className={`text-xs ${msg === "Saved" ? "text-emerald-600" : "text-red-600"}`}>{msg}</span>}
    </li>
  );
}
