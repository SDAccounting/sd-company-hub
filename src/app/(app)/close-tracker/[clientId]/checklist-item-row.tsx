"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toggleChecklistItem } from "../actions";
import { deleteTask, toggleChecklistStep } from "../edit-actions";
import { TaskForm, type EditableTask } from "../task-manager";
import { claudeSkillLink, describeSchedule, type DueBasis, type Frequency } from "@/lib/close-schedule";
import type { CloseChecklistItem } from "@/lib/types";

function dueLabel(due: string | null, done: boolean) {
  if (!due) return null;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const overdue = !done && due < todayStr;
  const [y, m, d] = due.split("-").map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  return { text, overdue };
}

export function ChecklistItemRow({
  item,
  closeId,
  clientId,
  context,
  claudeFolderUrl,
  assignee,
  emails = [],
  people = [],
  series = null,
  locked = false,
}: {
  /** The month is closed: nothing on it can be changed. */
  locked?: boolean;
  people?: { id: string; name: string }[];
  /** The standing task this step came from, when it has one: its repeat schedule can be changed here. */
  series?: { frequency: Frequency; only_months: number[] | null; anchor_date: string | null; once_month: string | null; due_basis: DueBasis | null; due_offset_days: number; due_day: number | null } | null;
  assignee?: string | null;
  emails?: { id: string; subject: string; fromName: string; webLink: string | null }[];
  item: CloseChecklistItem;
  closeId: string;
  clientId: string;
  context?: string;
  claudeFolderUrl?: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const due = dueLabel(item.due_date, item.is_done);

  const openSteps = (item.checklist ?? []).filter((s) => !s.done).length;
  if (editing && !locked) {
    const task: EditableTask = {
      id: item.id,
      phase: item.phase,
      title: item.title,
      frequency: series?.frequency ?? "monthly",
      only_months: series?.only_months ?? null,
      anchor_date: series?.anchor_date ?? null,
      once_month: series?.once_month ?? null,
      role: item.role,
      due_basis: series?.due_basis ?? null,
      due_offset_days: series?.due_offset_days ?? 0,
      due_day: series?.due_day ?? null,
      assignee_staff_id: item.assignee_staff_id,
      due_date: item.due_date,
      how_to: item.how_to,
      claude_skill: item.claude_skill,
      checklist: (item.checklist ?? []).map((s) => s.text),
    };
    return (
      <li className="py-2.5">
        <TaskForm scope={{ kind: "close", closeId, clientId }} initial={task} schedulable={false} seriesMode={series ? "existing" : "convert"} people={people} onDone={() => setEditing(false)} />
        {!series && (
          <p className="mt-1.5 text-xs text-slate-500">
            This task comes from the master checklist or the client&apos;s accounts. Unticked, your edits change this month only. To change it for every client, edit it in the{" "}
            <Link href="/close-tracker/template" className="underline hover:text-slate-800">
              master template
            </Link>
            .
          </p>
        )}
      </li>
    );
  }

  return (
    <li
      data-item-id={item.id}
      draggable={!locked}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", item.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className="flex items-start gap-3 py-2.5"
    >
      <span className="mt-0.5 cursor-grab select-none text-slate-300 hover:text-slate-500" title="Drag to reorder or move to another category">
        ⠿
      </span>
      <input
        type="checkbox"
        checked={item.is_done}
        disabled={pending || locked || (!item.is_done && openSteps > 0)}
        title={locked ? "This month is closed." : !item.is_done && openSteps > 0 ? `Tick the ${openSteps} sub-step${openSteps === 1 ? "" : "s"} below first` : undefined}
        onChange={(e) => {
          const checked = e.target.checked;
          startTransition(async () => setError((await toggleChecklistItem(item.id, closeId, clientId, checked)).error ?? null));
        }}
        className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-slate-900"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <span className={`text-sm ${item.is_done ? "text-slate-400 line-through" : "text-slate-900"}`}>
            {item.title}
          </span>
          <span className="flex shrink-0 items-center gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-500">
              <span className="capitalize">{item.role}</span>
              {assignee ? ` · ${assignee}` : ""}
            </span>
            {series && (
              <span className="text-slate-400" title="How often this repeats. Click Edit to change it.">
                ↻ {describeSchedule(series)}
              </span>
            )}
            {due && (
              <span className={due.overdue ? "font-medium text-red-600" : "text-slate-400"}>Due {due.text}</span>
            )}
            {!locked && (
            <button type="button" onClick={() => setEditing(true)} className="text-slate-400 hover:text-slate-800" title="Change this task for this month only">
              Edit
            </button>
            )}
            {!locked && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (!confirm('Delete "' + item.title + '" from this month?')) return;
                startTransition(async () => {
                  const r = await deleteTask({ kind: "close", closeId, clientId }, item.id);
                  if (r.error) setError(r.error);
                });
              }}
              className="text-slate-400 hover:text-red-600"
            >
              Delete
            </button>
            )}
          </span>
        </div>
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
        {item.checklist && item.checklist.length > 0 && (
          <ul className="mt-1.5 space-y-1">
            {item.checklist.map((step, i) => (
              <li key={i} className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={step.done}
                  disabled={pending || locked}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    startTransition(async () => {
                      const r = await toggleChecklistStep(item.id, clientId, i, checked);
                      if (r.error) setError(r.error);
                    });
                  }}
                  className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-slate-900"
                />
                <span className={step.done ? "text-slate-400 line-through" : "text-slate-700"}>{step.text}</span>
              </li>
            ))}
          </ul>
        )}
        {emails.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
            {emails.map((e) =>
              e.webLink ? (
                <a key={e.id} href={e.webLink} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline" title={e.fromName}>
                  ✉ {e.subject}
                </a>
              ) : (
                <span key={e.id} className="text-slate-500">
                  ✉ {e.subject}
                </span>
              ),
            )}
          </p>
        )}
        {(item.how_to || item.claude_skill) && !item.is_done && (
          <div className="mt-1 space-y-0.5 text-xs text-slate-500">
            {item.how_to && <p className="whitespace-pre-wrap">{item.how_to}</p>}
            {item.claude_skill && (
              <p>
                <a
                  href={claudeSkillLink(item.claude_skill, context, claudeFolderUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-orange-600 hover:text-orange-700"
                >
                  Open in Claude: {item.claude_skill} →
                </a>
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
