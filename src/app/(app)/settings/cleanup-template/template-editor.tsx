"use client";

import { useState, useTransition } from "react";
import { addTemplateItem, deleteTemplateItem } from "../../cleanup-ops/billing-actions";

export interface TemplateItemRow {
  id: string;
  phase: string;
  title: string;
  sort_order: number;
  admin_only: boolean;
}

function PhaseBlock({ phase, items }: { phase: string; items: TemplateItemRow[] }) {
  const [title, setTitle] = useState("");
  const [adminOnly, setAdminOnly] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ error?: string }>, onOk?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) setError(result.error);
      else onOk?.();
    });
  }

  return (
    <div className="px-5 py-4">
      <h2 className="text-sm font-semibold text-slate-900">{phase}</h2>
      <ul className="mt-2 space-y-1">
        {items.map((i) => (
          <li key={i.id} className="flex items-center justify-between gap-3 text-sm text-slate-700">
            <span>
              {i.title}
              {i.admin_only && <span className="ml-2 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] uppercase text-violet-700">admin</span>}
            </span>
            <button
              disabled={pending}
              onClick={() => {
                if (confirm(`Remove "${i.title}" from the default checklist? Existing engagements keep it.`)) {
                  run(() => deleteTemplateItem(i.id));
                }
              }}
              className="text-xs text-slate-300 hover:text-red-600"
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && title.trim()) run(() => addTemplateItem(phase, title, adminOnly), () => setTitle(""));
          }}
          placeholder={`Add a step to ${phase}`}
          className="min-w-64 flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
          <input type="checkbox" checked={adminOnly} onChange={(e) => setAdminOnly(e.target.checked)} className="accent-slate-900" />
          admin only
        </label>
        <button
          disabled={pending || !title.trim()}
          onClick={() => run(() => addTemplateItem(phase, title, adminOnly), () => setTitle(""))}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Add
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function TemplateEditor({ phases, items, bare = false }: { phases: string[]; items: TemplateItemRow[]; bare?: boolean }) {
  return (
    <div className={bare ? "-mx-5 -my-4 divide-y divide-slate-100" : "mt-6 max-w-3xl divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white"}>
      {phases.map((p) => (
        <PhaseBlock key={p} phase={p} items={items.filter((i) => i.phase === p)} />
      ))}
      {phases.length === 0 && <div className="px-5 py-6 text-sm text-slate-500">The default checklist has no steps yet.</div>}
    </div>
  );
}
