"use client";

import { useState, useTransition } from "react";
import { updateWorkLogNote } from "../actions";

export function EditNote({
  entryId,
  engagementId,
  note,
  canEdit,
}: {
  entryId: string;
  engagementId: string;
  note: string | null;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!editing) {
    return (
      <span className="flex-1 whitespace-pre-wrap">
        {note ?? "—"}
        {canEdit && (
          <button
            onClick={() => {
              setValue(note ?? "");
              setError(null);
              setEditing(true);
            }}
            className="ml-2 text-xs text-slate-400 hover:text-slate-900"
          >
            Edit
          </button>
        )}
      </span>
    );
  }

  return (
    <span className="flex flex-1 flex-col gap-1">
      <textarea
        value={value}
        onChange={(e) => setValue(e.target.value)}
        rows={2}
        className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm"
      />
      <span className="flex items-center gap-2">
        <button
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await updateWorkLogNote(entryId, engagementId, value);
              if (result.error) setError(result.error);
              else setEditing(false);
            })
          }
          className="rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button onClick={() => setEditing(false)} className="text-xs text-slate-500 hover:text-slate-900">
          Cancel
        </button>
        {error && <span className="text-[11px] text-red-600">{error}</span>}
      </span>
    </span>
  );
}
