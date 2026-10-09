"use client";

import { useState, useTransition } from "react";
import { addChecklistStep } from "../actions";

export function AddStepForm({ engagementId, phase }: { engagementId: string; phase: string }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!title.trim()) return;
    setError(null);
    startTransition(async () => {
      const result = await addChecklistStep(engagementId, phase, title);
      if (result.error) {
        setError(result.error);
      } else {
        setTitle("");
        setOpen(false);
      }
    });
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="py-2 text-xs text-slate-400 hover:text-slate-700">
        + Add step
      </button>
    );
  }

  return (
    <div className="py-2">
      <div className="flex items-center gap-2">
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") setOpen(false);
          }}
          placeholder="New step…"
          className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button
          onClick={submit}
          disabled={pending}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          Add
        </button>
        <button onClick={() => setOpen(false)} className="text-xs text-slate-400 hover:text-slate-700">
          Cancel
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
