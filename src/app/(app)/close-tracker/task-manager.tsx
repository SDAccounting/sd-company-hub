"use client";

import { useState, useTransition } from "react";
import { deleteTask, saveTask, type TaskScope } from "./edit-actions";
import { useCategories } from "./categories-context";
import { basisForPhase } from "@/lib/close-categories";
import {
  DUE_BASIS_LABEL,
  FREQUENCIES,
  MONTH_NAMES,
  describeSchedule,
  type DueBasis,
  type Frequency,
  type TaskRole,
} from "@/lib/close-schedule";

export interface EditableTask {
  id: string;
  phase: string;
  title: string;
  frequency: Frequency;
  only_months: number[] | null;
  anchor_date: string | null;
  once_month: string | null;
  role: TaskRole;
  due_basis: DueBasis | null;
  due_offset_days: number;
  due_day?: number | null;
  assignee_staff_id?: string | null;
  due_date?: string | null;
  how_to: string | null;
  claude_skill: string | null;
  checklist?: string[] | null;
}

const inputCls = "rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900";
const btnCls =
  "rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

export function TaskForm({
  scope,
  initial,
  schedulable,
  people,
  onDone,
  seriesMode,
}: {
  scope: TaskScope;
  initial?: EditableTask;
  schedulable: boolean;
  /** Close page only: "existing" = this live task came from a standing task (edit it for every future month); "new" = offer to make a new repeating task. */
  seriesMode?: "existing" | "new" | "convert";
  people: { id: string; name: string }[];
  onDone: () => void;
}) {
  const cats = useCategories();
  const [phase, setPhase] = useState(initial?.phase ?? "Additional Items");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [frequency, setFrequency] = useState<Frequency>(initial?.frequency ?? "monthly");
  const [months, setMonths] = useState<number[]>(initial?.only_months ?? []);
  const [anchor, setAnchor] = useState(initial?.anchor_date ?? "");
  const [onceMonth, setOnceMonth] = useState(initial?.once_month?.slice(0, 7) ?? "");
  const [role, setRole] = useState<TaskRole>(initial?.role ?? "preparer");
  const [dueBasis, setDueBasis] = useState<DueBasis | "">(initial?.due_basis ?? "");
  const [offset, setOffset] = useState(String(initial?.due_offset_days ?? 0));
  const [dueDate, setDueDate] = useState(initial?.due_date ?? "");
  const [dueDay, setDueDay] = useState(String(initial?.due_day ?? 15));
  const [assignee, setAssignee] = useState(initial?.assignee_staff_id ?? "");
  const [howTo, setHowTo] = useState(initial?.how_to ?? "");
  const [skill, setSkill] = useState(initial?.claude_skill ?? "");
  const [steps, setSteps] = useState((initial?.checklist ?? []).join("\n"));
  const [applySeries, setApplySeries] = useState(seriesMode === "existing");
  const showSchedule = schedulable || applySeries;
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const toggleMonth = (m: number) =>
    setMonths((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m].sort((a, b) => a - b)));
  const quarterPreset = (first: number) => setMonths([first, first + 3, first + 6, first + 9]);

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await saveTask(scope, initial?.id ?? null, {
        phase,
        title,
        frequency,
        only_months: frequency === "quarterly" || frequency === "annually" ? months : null,
        anchor_date: frequency === "weekly" || frequency === "biweekly" ? anchor || null : null,
        once_month: frequency === "one_off" && onceMonth ? `${onceMonth}-01` : null,
        role,
        due_basis: dueBasis || null,
        due_offset_days: Number(offset) || 0,
        due_day: dueBasis === "fixed_day" ? Number(dueDay) || 1 : null,
        assignee_staff_id: assignee || null,
        due_date: dueDate || null,
        how_to: howTo,
        claude_skill: skill || null,
        checklist: steps.split("\n"),
        applyToSeries: applySeries,
      });
      if (result.error) setError(result.error);
      else onDone();
    });
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap gap-2">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Task"
          className={`${inputCls} min-w-64 flex-1`}
          autoFocus
        />
        <select value={phase} onChange={(e) => setPhase(e.target.value)} className={inputCls}>
          {[...cats.map((c) => c.name), ...(initial && !cats.some((c) => c.name === initial.phase) ? [initial.phase] : [])].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>

      {seriesMode && (
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={applySeries} onChange={(e) => setApplySeries(e.target.checked)} className="h-3.5 w-3.5 accent-slate-900" />
          {seriesMode === "existing"
            ? "Apply to every future month (untick to change this month only)"
            : seriesMode === "convert"
              ? "Set how often this repeats for this client (weekly, monthly…) from now on"
              : "Repeat this task"}
        </label>
      )}

      {showSchedule && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-slate-500">Repeats</label>
            <select value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)} className={inputCls}>
              {FREQUENCIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
            {(frequency === "weekly" || frequency === "biweekly") && (
              <>
                <label className="text-xs text-slate-500">A date it falls on</label>
                <input type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} className={inputCls} />
              </>
            )}
            {frequency === "one_off" && (
              <>
                <label className="text-xs text-slate-500">Month (blank = next close)</label>
                <input type="month" value={onceMonth} onChange={(e) => setOnceMonth(e.target.value)} className={inputCls} />
              </>
            )}
          </div>

          {(frequency === "quarterly" || frequency === "annually") && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-500">Months:</span>
              {MONTH_NAMES.map((name, i) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggleMonth(i + 1)}
                  className={`rounded-md border px-2 py-1 text-xs ${
                    months.includes(i + 1)
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-300 bg-white text-slate-700"
                  }`}
                >
                  {name}
                </button>
              ))}
              {frequency === "quarterly" && (
                <span className="ml-2 flex gap-2 text-xs text-slate-500">
                  Quick pick:
                  <button type="button" className="underline" onClick={() => quarterPreset(1)}>
                    Jan/Apr/Jul/Oct
                  </button>
                  <button type="button" className="underline" onClick={() => quarterPreset(2)}>
                    Feb/May/Aug/Nov
                  </button>
                  <button type="button" className="underline" onClick={() => quarterPreset(3)}>
                    Mar/Jun/Sep/Dec
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-slate-500">Done by</label>
        <select value={role} onChange={(e) => setRole(e.target.value as TaskRole)} className={inputCls} title="Goes to whoever is the close's preparer or reviewer">
          <option value="preparer">Preparer</option>
          <option value="reviewer">Reviewer</option>
        </select>
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={inputCls} title="Optional: always give this task to one person">
          <option value="">The close&apos;s {role}</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              Always {p.name}
            </option>
          ))}
        </select>
        {showSchedule && (
          <>
            <label className="text-xs text-slate-500">Due</label>
            <select value={dueBasis} onChange={(e) => setDueBasis(e.target.value as DueBasis | "")} className={inputCls}>
              <option value="">Usual for this phase ({DUE_BASIS_LABEL[basisForPhase(phase, cats)]})</option>
              {(Object.keys(DUE_BASIS_LABEL) as DueBasis[]).map((b) => (
                <option key={b} value={b}>
                  {DUE_BASIS_LABEL[b]}
                </option>
              ))}
            </select>
            {dueBasis === "fixed_day" ? (
              <>
                <input type="number" min={1} max={31} value={dueDay} onChange={(e) => setDueDay(e.target.value)} className={`${inputCls} w-20`} title="Day of the month (the month after the close month)" />
                <span className="text-xs text-slate-400">of the month the close is worked in</span>
              </>
            ) : (
              <>
                <input type="number" value={offset} onChange={(e) => setOffset(e.target.value)} className={`${inputCls} w-20`} title="Days after (+) or before (-) that date" />
                <span className="text-xs text-slate-400">days after</span>
              </>
            )}
          </>
        )}
        {scope.kind === "close" && (
          <>
            <label className="text-xs text-slate-500">{showSchedule ? "This month's due date" : "Due date"}</label>
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
          </>
        )}
      </div>

      <textarea
        value={howTo}
        onChange={(e) => setHowTo(e.target.value)}
        placeholder="How to do it (instructions, links)"
        rows={2}
        className={`${inputCls} w-full`}
      />
      <textarea
        value={steps}
        onChange={(e) => setSteps(e.target.value)}
        placeholder="Steps (a checklist inside the task), one per line"
        rows={3}
        className={`${inputCls} w-full`}
      />
      <div className="flex items-center gap-2">
        <label className="text-xs text-slate-500">Claude skill</label>
        <input value={skill} onChange={(e) => setSkill(e.target.value)} placeholder="skill name, if needed" className={`${inputCls} w-56`} />
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={submit}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
        >
          {pending ? "Saving…" : initial ? "Save" : "Add task"}
        </button>
        <button type="button" onClick={onDone} className={btnCls}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** "+ Add task" for a single month's live checklist. */
export function AddTaskInline({ scope, people }: { scope: TaskScope; people: { id: string; name: string }[] }) {
  const [adding, setAdding] = useState(false);
  return adding ? (
    <TaskForm scope={scope} schedulable={false} seriesMode="new" people={people} onDone={() => setAdding(false)} />
  ) : (
    <button type="button" className={btnCls} onClick={() => setAdding(true)}>
      + Add task
    </button>
  );
}

function TaskRow({ scope, task, schedulable, people }: { scope: TaskScope; task: EditableTask; schedulable: boolean; people: { id: string; name: string }[] }) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (editing) {
    return (
      <li className="py-2">
        <TaskForm scope={scope} initial={task} schedulable={schedulable} people={people} onDone={() => setEditing(false)} />
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <span className="text-sm text-slate-900">{task.title}</span>
        <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs capitalize text-slate-500">{people.find((p) => p.id === task.assignee_staff_id)?.name ?? task.role}</span>
        {schedulable && task.due_basis === "fixed_day" && task.due_day && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Due day {task.due_day}</span>}
        {task.checklist && task.checklist.length > 0 && (
          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">{task.checklist.length} steps</span>
        )}
        {schedulable && task.frequency !== "monthly" && (
          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
            {describeSchedule(task)}
          </span>
        )}
        {error && <span className="ml-2 text-xs text-red-600">{error}</span>}
      </div>
      <div className="flex shrink-0 gap-1.5">
        <button type="button" className={btnCls} onClick={() => setEditing(true)}>
          Edit
        </button>
        <button
          type="button"
          disabled={pending}
          className={btnCls}
          onClick={() => {
            if (!confirm(`Delete "${task.title}"?`)) return;
            startTransition(async () => {
              const r = await deleteTask(scope, task.id);
              if (r.error) setError(r.error);
            });
          }}
        >
          Delete
        </button>
      </div>
    </li>
  );
}

export function TaskManager({
  scope,
  tasks,
  schedulable,
  people = [],
}: {
  scope: TaskScope;
  tasks: EditableTask[];
  schedulable: boolean;
  people?: { id: string; name: string }[];
}) {
  const [adding, setAdding] = useState(false);
  const known = useCategories().map((c) => c.name);
  const phases = [...known, ...Array.from(new Set(tasks.map((t) => t.phase))).filter((n) => !known.includes(n))].filter(
    (name) => tasks.some((t) => t.phase === name),
  );

  return (
    <div className="space-y-4">
      <div>
        {adding ? (
          <TaskForm scope={scope} schedulable={schedulable} people={people} onDone={() => setAdding(false)} />
        ) : (
          <button type="button" className={btnCls} onClick={() => setAdding(true)}>
            + Add task
          </button>
        )}
      </div>

      {phases.map((phase) => (
        <div key={phase} className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{phase}</h2>
          <ul className="mt-2 divide-y divide-slate-100">
            {tasks
              .filter((t) => t.phase === phase)
              .map((t) => (
                <TaskRow key={t.id} scope={scope} task={t} schedulable={schedulable} people={people} />
              ))}
          </ul>
        </div>
      ))}
      {tasks.length === 0 && <p className="text-sm text-slate-500">No tasks yet.</p>}
    </div>
  );
}
