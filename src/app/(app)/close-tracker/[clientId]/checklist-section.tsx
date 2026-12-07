"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { moveChecklistItem } from "../edit-actions";

type Tab = "soon" | "later" | "done";

/**
 * One category on a month's checklist, with Due soon / Due later / Completed tabs like Double.
 * Also a drop target for tasks dragged from this or another category.
 */
export function ChecklistSection({
  phase,
  closeId,
  clientId,
  soon,
  later,
  done,
  counts,
}: {
  phase: string;
  closeId: string;
  clientId: string;
  soon: ReactNode;
  later: ReactNode;
  done: ReactNode;
  counts: { soon: number; later: number; done: number };
}) {
  const total = counts.soon + counts.later + counts.done;
  const [tab, setTab] = useState<Tab>(counts.soon > 0 || counts.later === 0 ? "soon" : "later");
  const [over, setOver] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    const on = () => setDragging(true);
    const off = () => setDragging(false);
    window.addEventListener("dragstart", on);
    window.addEventListener("dragend", off);
    window.addEventListener("drop", off);
    return () => {
      window.removeEventListener("dragstart", on);
      window.removeEventListener("dragend", off);
      window.removeEventListener("drop", off);
    };
  }, []);

  // Categories with nothing in them only appear while a task is being dragged, so there's somewhere to drop it.
  if (total === 0 && !dragging) return null;

  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "soon", label: "Due soon", n: counts.soon },
    { id: "later", label: "Due later", n: counts.later },
    { id: "done", label: "Completed", n: counts.done },
  ];
  const shown = tab === "soon" ? soon : tab === "later" ? later : done;
  const shownCount = counts[tab];

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const itemId = e.dataTransfer.getData("text/plain");
        if (!itemId) return;
        // A drop on a task puts it just before that task; anywhere else means the end of the category.
        const before = (e.target as HTMLElement).closest("[data-item-id]")?.getAttribute("data-item-id") ?? null;
        if (before === itemId) return;
        startTransition(async () => {
          const r = await moveChecklistItem(closeId, clientId, itemId, phase, before);
          setError(r.error ?? null);
        });
      }}
      className={`rounded-xl border bg-white p-5 transition-colors ${over ? "border-emerald-500 bg-emerald-50/40" : "border-slate-200"}`}
    >
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{phase}</h2>
      <div className="mt-2 flex gap-5 border-b border-slate-100 text-sm">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 pb-1.5 ${tab === t.id ? "border-indigo-600 font-medium text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}
          >
            {t.label}
            {t.n > 0 ? ` (${t.n})` : ""}
          </button>
        ))}
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      <ul className="divide-y divide-slate-100">{shown}</ul>
      {shownCount === 0 && <p className="py-3 text-center text-xs text-slate-400">{total === 0 ? "Drop a task here" : tab === "done" ? "Nothing completed yet." : "Nothing here."}</p>}
    </div>
  );
}
