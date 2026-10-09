"use client";

import { useState, useTransition } from "react";
import { logTime } from "../../timesheet/actions";
import { todayISO } from "@/lib/timesheet";

export function HoursForm({
  clientId,
  categoryId,
  engagementId,
}: {
  clientId: string;
  categoryId: string | null;
  engagementId: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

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
        startTransition(async () => {
          const result = await logTime({ clientId, categoryId, engagementId, entryDate, hours, note });
          if (result.error) {
            setError(result.error);
          } else {
            form.reset();
          }
        });
      }}
      className="flex flex-col gap-2 sm:flex-row sm:flex-wrap"
    >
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
      {error && <p className="w-full text-sm text-red-600">{error}</p>}
    </form>
  );
}
