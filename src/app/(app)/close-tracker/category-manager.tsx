"use client";

import { useState, useTransition } from "react";
import { useCategories } from "./categories-context";
import { addCategory, deleteCategory, moveCategory, renameCategory, setCategoryBasis, setCategorySoonDays } from "./category-actions";
import { DUE_BASIS_LABEL } from "@/lib/close-schedule";

const inputCls = "rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900";
const btnCls = "rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40";

export function CategoryManager() {
  const cats = useCategories();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState("");

  const run = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    startTransition(async () => {
      setError(null);
      const r = await fn();
      if (r.error) setError(r.error);
      else after?.();
    });

  return (
    <details className="rounded-xl border border-slate-200 bg-white p-5">
      <summary className="cursor-pointer text-sm font-medium text-slate-700">Categories ({cats.length}): add, rename, reorder</summary>
      <p className="mt-2 text-xs text-slate-500">
        Every task belongs to a category. The order here is the order of the checklist. &ldquo;Default due&rdquo; is the date tasks in that category hang off unless a task says otherwise.
      </p>
      <ul className="mt-3 divide-y divide-slate-100">
        {cats.map((c, i) => (
          <li key={c.name} className="flex flex-wrap items-center gap-2 py-2">
            {renaming === c.name ? (
              <>
                <input value={renameTo} onChange={(e) => setRenameTo(e.target.value)} className={`${inputCls} w-56`} autoFocus />
                <button className={btnCls} disabled={pending} onClick={() => run(() => renameCategory(c.name, renameTo), () => setRenaming(null))}>
                  Save
                </button>
                <button className={btnCls} onClick={() => setRenaming(null)}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <span className="min-w-48 text-sm text-slate-900">{c.name}</span>
                <select
                  value={c.due_basis ?? "close"}
                  disabled={pending}
                  onChange={(e) => run(() => setCategoryBasis(c.name, e.target.value as "statement" | "categorize" | "close"))}
                  className={inputCls}
                  title="Default due date for tasks in this category"
                >
                  {(["statement", "categorize", "close"] as const).map((b) => (
                    <option key={b} value={b}>
                      Default due: {DUE_BASIS_LABEL[b]}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1 text-xs text-slate-500" title="Tasks due within this many days (or overdue) show under Due soon">
                  Due soon within
                  <input
                    type="number"
                    min={0}
                    max={90}
                    defaultValue={c.soon_days ?? 7}
                    disabled={pending}
                    onBlur={(e) => Number(e.target.value) !== (c.soon_days ?? 7) && run(() => setCategorySoonDays(c.name, Number(e.target.value)))}
                    className={`${inputCls} w-16`}
                  />
                  days
                </label>
                <button className={btnCls} disabled={pending || i === 0} onClick={() => run(() => moveCategory(c.name, "up"))} title="Move up">
                  ↑
                </button>
                <button className={btnCls} disabled={pending || i === cats.length - 1} onClick={() => run(() => moveCategory(c.name, "down"))} title="Move down">
                  ↓
                </button>
                <button
                  className={btnCls}
                  onClick={() => {
                    setRenaming(c.name);
                    setRenameTo(c.name);
                  }}
                >
                  Rename
                </button>
                <button
                  className={btnCls}
                  disabled={pending}
                  onClick={() => confirm(`Delete the category "${c.name}"?`) && run(() => deleteCategory(c.name))}
                >
                  Delete
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New category name"
          className={`${inputCls} w-64`}
          onKeyDown={(e) => e.key === "Enter" && newName.trim() && run(() => addCategory(newName), () => setNewName(""))}
        />
        <button className={btnCls} disabled={pending || !newName.trim()} onClick={() => run(() => addCategory(newName), () => setNewName(""))}>
          + Add category
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </details>
  );
}
