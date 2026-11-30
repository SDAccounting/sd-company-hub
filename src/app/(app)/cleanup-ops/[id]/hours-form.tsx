"use client";

import { useState, useTransition } from "react";
import { logTime } from "../../timesheet/actions";
import { todayISO } from "@/lib/timesheet";

export function HoursForm({
  clientId,
  categoryId,
  engagementId,
  adminCategoryId,
}: {
  clientId: string;
  categoryId: string | null;
  engagementId: string;
  adminCategoryId: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [isAdminTime, setIsAdminTime] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const hours = Number(data.get("hours"));
        const entryDate = String(data.get("date") || todayISO());
        const note = String(data.get("note") || "").trim() || null;
        if (!hours || hours <= 0) return;
        setError(null);
        setSaved(null);
        const adminTime = isAdminTime;
        startTransition(async () => {
          const result = await logTime(
            adminTime
              ? { clientId: null, categoryId: adminCategoryId, engagementId: null, entryDate, hours, note }
              : { clientId, categoryId, engagementId, entryDate, hours, note },
          );
          if (result.error) {
            setError(result.error);
          } else {
            form.reset();
            setIsAdminTime(false);
            setSaved(adminTime ? "Logged as admin time (not tied to this client)." : "Logged.");
          }
        });
      }}
      className="flex flex-col gap-2 sm:flex-row sm:flex-wrap"
    >
      <select
        value={isAdminTime ? "admin" : "year"}
        onChange={(e) => setIsAdminTime(e.target.value === "admin")}
        className="rounded-md border border-slate-300 px-3 py-2 text-sm"
      >
        <option value="year">This client year</option>
        <option value="admin">Admin time (not for this client)</option>
      </select>
      <input
        type="date"
        name="date"
        defaultValue={todayISO()}
        className="rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <input
        name="hours"
        type="number"
        step="0.25"
        min="0.25"
        required
        placeholder="Hours"
        className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:w-24"
      />
      <input
        name="note"
        placeholder="What did you work on?"
        className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Logging…" : "Log hours"}
      </button>
      {saved && <p className="w-full text-sm text-emerald-700">{saved}</p>}
      {error && <p className="w-full text-sm text-red-600">{error}</p>}
    </form>
  );
}
