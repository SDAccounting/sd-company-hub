"use client";

import { useState, useTransition } from "react";
import { moveStep, setChecklistBlocked, setChecklistDone, setChecklistNote } from "../actions";
import type { CleanupChecklistItem } from "@/lib/types";

export function ChecklistRow({
  item,
  engagementId,
  doneByName,
  accountName,
  prevId,
  nextId,
}: {
  item: CleanupChecklistItem;
  engagementId: string;
  doneByName: string | null;
  accountName: string | null;
  prevId: string | null;
  nextId: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [noteOpen, setNoteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function run(action: () => Promise<{ error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) setError(result.error);
    });
  }

  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <span className="flex flex-col leading-none text-slate-300">
          <button
            disabled={pending || !prevId}
            onClick={() => prevId && run(() => moveStep(item.id, prevId, engagementId, "up"))}
            title="Move up"
            className="px-0.5 text-[10px] hover:text-slate-700 disabled:opacity-30"
          >
            ▲
          </button>
          <button
            disabled={pending || !nextId}
            onClick={() => nextId && run(() => moveStep(item.id, nextId, engagementId, "down"))}
            title="Move down"
            className="px-0.5 text-[10px] hover:text-slate-700 disabled:opacity-30"
          >
            ▼
          </button>
        </span>
        <input
          type="checkbox"
          checked={item.is_done}
          disabled={pending}
          onChange={(e) => run(() => setChecklistDone(item.id, engagementId, e.target.checked))}
          className="h-4 w-4 rounded border-slate-300 accent-slate-900"
        />
        <span
          className={`flex-1 text-sm ${
            item.is_done ? "text-slate-400 line-through" : item.is_blocked ? "text-red-600" : "text-slate-900"
          }`}
        >
          {item.title}
          {accountName && (
            <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-600">{accountName}</span>
          )}
          {item.admin_only && (
            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">admin</span>
          )}
        </span>
        {item.is_done && item.done_at && (
          <span className="text-xs text-slate-400">
            {new Date(item.done_at).toLocaleDateString("en-CA")}
            {doneByName && ` · ${doneByName}`}
          </span>
        )}
        {!item.is_done && (
          <button
            disabled={pending}
            onClick={() => run(() => setChecklistBlocked(item.id, engagementId, !item.is_blocked))}
            className={`text-xs ${item.is_blocked ? "font-medium text-red-600" : "text-slate-300 hover:text-red-500"}`}
          >
            {item.is_blocked ? "Blocked" : "Block"}
          </button>
        )}
        <button
          onClick={() => setNoteOpen((v) => !v)}
          title={item.note ? "Has a note" : "Add a note"}
          className={`text-xs ${item.note ? "font-medium text-amber-600" : "text-slate-400 hover:text-slate-700"}`}
        >
          Note
        </button>
      </div>
      {noteOpen && (
        <textarea
          defaultValue={item.note ?? ""}
          placeholder="Where did this get stuck? What's the status?"
          rows={2}
          onBlur={(e) => {
            if ((e.target.value.trim() || null) !== (item.note ?? null)) {
              run(() => setChecklistNote(item.id, engagementId, e.target.value));
            }
          }}
          className="ml-7 mt-2 w-[calc(100%-1.75rem)] rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      )}
      {!noteOpen && item.note && <p className="ml-7 mt-1 text-xs text-slate-500">{item.note}</p>}
      {error && <p className="ml-7 mt-1 text-xs text-red-600">{error}</p>}
    </li>
  );
}
