"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { savePriorities } from "../priority-actions";
import { STATUS_LABEL, STATUS_STYLE } from "@/lib/cleanup";
import type { EngagementStatus } from "@/lib/types";

export interface BoardCard {
  id: string;
  client: string;
  year: string;
  scope: string;
  status: EngagementStatus;
  done: number;
  total: number;
  blocked: number;
  hours: number;
}

export interface BoardColumn {
  id: string | null;
  name: string;
  cards: BoardCard[];
}

const key = (id: string | null) => id ?? "unassigned";

export function PriorityBoard({ initial }: { initial: BoardColumn[] }) {
  const [cols, setCols] = useState(initial);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function persist(next: BoardColumn[], prev: BoardColumn[]) {
    const changed = next.filter((c, i) => c.cards.map((x) => x.id).join() !== prev[i].cards.map((x) => x.id).join());
    if (changed.length === 0) return;
    setError(null);
    startTransition(async () => {
      const result = await savePriorities(changed.map((c) => ({ staffId: c.id, ids: c.cards.map((x) => x.id) })));
      if (result.error) {
        setError(result.error);
        setCols(prev);
      }
    });
  }

  function move(cardId: string, toColumn: string, beforeCardId: string | null) {
    const prev = cols;
    const card = prev.flatMap((c) => c.cards).find((x) => x.id === cardId);
    if (!card) return;
    const next = prev.map((c) => ({ ...c, cards: c.cards.filter((x) => x.id !== cardId) }));
    const target = next.find((c) => key(c.id) === toColumn);
    if (!target) return;
    const at = beforeCardId ? target.cards.findIndex((x) => x.id === beforeCardId) : -1;
    target.cards.splice(at < 0 ? target.cards.length : at, 0, card);
    setCols(next);
    persist(next, prev);
  }

  function nudge(cardId: string, colKey: string, direction: -1 | 1) {
    const col = cols.find((c) => key(c.id) === colKey);
    if (!col) return;
    const i = col.cards.findIndex((x) => x.id === cardId);
    const swapWith = col.cards[i + direction];
    if (i < 0 || !swapWith) return;
    // moving down = drop before the card two places along (or at the end)
    if (direction === -1) move(cardId, colKey, swapWith.id);
    else move(cardId, colKey, col.cards[i + 2]?.id ?? null);
  }

  return (
    <div>
      {error && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">Couldn&apos;t save that change: {error}</div>}
      <div className="flex items-start gap-4 overflow-x-auto pb-4">
        {cols.map((col) => {
          const ck = key(col.id);
          return (
            <div
              key={ck}
              onDragOver={(e) => {
                e.preventDefault();
                setOverKey(ck);
              }}
              onDragLeave={() => setOverKey((k) => (k === ck ? null : k))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId) move(dragId, ck, null);
                setDragId(null);
                setOverKey(null);
              }}
              className={`w-72 shrink-0 rounded-xl border bg-slate-50 ${overKey === ck ? "border-blue-400 bg-blue-50" : "border-slate-200"}`}
            >
              <div className="flex items-baseline justify-between px-3 py-2.5">
                <h2 className="text-sm font-semibold text-slate-900">{col.name}</h2>
                <span className="text-xs text-slate-400">{col.cards.length} open</span>
              </div>
              <ul className="min-h-16 space-y-2 px-2 pb-3">
                {col.cards.map((card, index) => {
                  const pct = card.total ? Math.round((card.done / card.total) * 100) : 0;
                  return (
                    <li
                      key={card.id}
                      draggable
                      onDragStart={(e) => {
                        setDragId(card.id);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", card.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverKey(null);
                      }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (dragId && dragId !== card.id) move(dragId, ck, card.id);
                        setDragId(null);
                        setOverKey(null);
                      }}
                      className={`cursor-grab rounded-lg border border-slate-200 bg-white p-3 shadow-sm active:cursor-grabbing ${dragId === card.id ? "opacity-40" : ""}`}
                    >
                      <div className="flex items-start gap-2">
                        {col.id && (
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
                            {index + 1}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <Link href={`/cleanup-ops/${card.id}`} className="block text-sm font-medium text-slate-900 hover:text-slate-600">
                            {card.client} · {card.year}
                          </Link>
                          <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">{card.scope}</div>
                        </div>
                        <span className="flex flex-col leading-none text-slate-300">
                          <button onClick={() => nudge(card.id, ck, -1)} disabled={index === 0} title="Move up" className="px-0.5 text-[10px] hover:text-slate-700 disabled:opacity-30">
                            ▲
                          </button>
                          <button onClick={() => nudge(card.id, ck, 1)} disabled={index === col.cards.length - 1} title="Move down" className="px-0.5 text-[10px] hover:text-slate-700 disabled:opacity-30">
                            ▼
                          </button>
                        </span>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[card.status]}`}>{STATUS_LABEL[card.status]}</span>
                        {card.blocked > 0 && <span className="text-[11px] text-red-600">{card.blocked} blocked</span>}
                        <span className="ml-auto text-[11px] text-slate-400">{card.hours ? `${card.hours.toFixed(1).replace(/\.0$/, "")} h` : ""}</span>
                      </div>
                      <div className="mt-2 h-1 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        {card.done}/{card.total} steps
                      </div>
                    </li>
                  );
                })}
                {col.cards.length === 0 && <li className="rounded-lg border border-dashed border-slate-300 px-3 py-4 text-center text-xs text-slate-400">Drop a year here</li>}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
