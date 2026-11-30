"use client";

import { useState, useTransition } from "react";
import { logTime } from "../../timesheet/actions";
import { todayISO } from "@/lib/timesheet";

const ADMIN = "__admin__";

export function HoursEntryForm({
  categoryId,
  adminCategoryId,
  engagements,
}: {
  categoryId: string | null;
  adminCategoryId: string | null;
  engagements: { id: string; clientId: string; label: string }[];
}) {
  const [engagementId, setEngagementId] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const isAdminTime = engagementId === ADMIN;
        const engagement = engagements.find((g) => g.id === engagementId);
        const hours = Number(data.get("hours"));
        if (!engagement && !isAdminTime) return setError("Pick the client year the time belongs to, or Admin time.");
        if (!hours || hours <= 0) return;
        setError(null);
        setSaved(false);
        startTransition(async () => {
          const result = await logTime({
            clientId: engagement?.clientId ?? null,
            categoryId: engagement ? categoryId : adminCategoryId,
            engagementId: engagement?.id ?? null,
            entryDate: String(data.get("date") || todayISO()),
            hours,
            note: String(data.get("note") || "").trim() || null,
          });
          if (result.error) {
            setError(result.error);
          } else {
            form.reset();
            setEngagementId("");
            setSaved(true);
          }
        });
      }}
      className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4"
    >
      <div className="min-w-60 flex-1">
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-400">Client year</label>
        <select
          value={engagementId}
          onChange={(e) => setEngagementId(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          <option value="">Choose the cleanup year…</option>
          <option value={ADMIN}>Admin time (not tied to a client)</option>
          {engagements.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-400">Date</label>
        <input type="date" name="date" defaultValue={todayISO()} className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
      </div>
      <div className="w-24">
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-400">Hours</label>
        <input
          type="number"
          name="hours"
          step="0.25"
          min="0.25"
          max="24"
          required
          placeholder="2.5"
          className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        />
      </div>
      <div className="min-w-56 flex-1">
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-400">Note</label>
        <input name="note" placeholder="What you worked on" className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
      </div>
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
      >
        {pending ? "Saving…" : "Log hours"}
      </button>
      {saved && <span className="text-xs text-emerald-700">Logged, and it&apos;s on your timesheet too.</span>}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </form>
  );
}
