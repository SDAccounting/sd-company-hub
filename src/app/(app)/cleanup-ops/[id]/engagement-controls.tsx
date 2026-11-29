"use client";

import { useState, useTransition } from "react";
import { setEngagementAssignee, setEngagementStatus } from "../actions";
import { STATUS_OPTIONS } from "@/lib/cleanup";
import type { EngagementStatus } from "@/lib/types";

export function EngagementControls({
  engagementId,
  status,
  assigneeId,
  staffList,
  canAssign,
}: {
  engagementId: string;
  status: EngagementStatus;
  assigneeId: string | null;
  staffList: { id: string; full_name: string }[];
  canAssign: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<{ error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) setError(result.error);
    });
  }

  return (
    <div className="flex flex-wrap items-end gap-4">
      <div>
        <label className="block text-xs uppercase tracking-wide text-slate-400">Status</label>
        <select
          defaultValue={status}
          disabled={pending}
          onChange={(e) => run(() => setEngagementStatus(engagementId, e.target.value as EngagementStatus))}
          className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs uppercase tracking-wide text-slate-400">Assigned to</label>
        {!canAssign && (
          <div className="mt-1 py-1.5 text-sm text-slate-700">
            {staffList.find((s) => s.id === assigneeId)?.full_name ?? "Unassigned"}
          </div>
        )}
        <select
          hidden={!canAssign}
          defaultValue={assigneeId ?? ""}
          disabled={pending}
          onChange={(e) => run(() => setEngagementAssignee(engagementId, e.target.value || null))}
          className="mt-1 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          <option value="">Unassigned</option>
          {staffList.map((s) => (
            <option key={s.id} value={s.id}>
              {s.full_name}
            </option>
          ))}
        </select>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
