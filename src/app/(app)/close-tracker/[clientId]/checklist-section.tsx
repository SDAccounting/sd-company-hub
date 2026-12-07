"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { moveChecklistItem } from "../edit-actions";

/** One category on a month's checklist: a drop target for tasks dragged from this or another category. */
export function ChecklistSection({ phase, closeId, clientId, empty, children }: { phase: string; closeId: string; clientId: string; empty: boolean; children: ReactNode }) {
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
  if (empty && !dragging) return null;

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
        // A drop on a task is handled by that task (it sets data-before); anywhere else means the end of the category.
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
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      <ul className="mt-3 divide-y divide-slate-100">{children}</ul>
      {empty && <p className="py-3 text-center text-xs text-slate-400">Drop a task here</p>}
    </div>
  );
}
