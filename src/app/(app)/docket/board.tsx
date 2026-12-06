"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleChecklistItem } from "../close-tracker/actions";
import type { CloseDue } from "@/lib/close-daily";
import { addDocketTask, deleteDocketTask, markDocketSeen, reassignDocketTask, updateDocketTask, type Bucket } from "./actions";

export interface DocketTask {
  id: string;
  text: string;
  bucket: Bucket;
  done: boolean;
  kind: string;
  source: string;
  webLink: string | null;
  unseen: boolean;
  assigneeId: string;
  createdById: string | null;
  createdAt: string;
}

const BUCKETS: Bucket[] = ["today", "week", "future"];
const LABEL: Record<Bucket, string> = { today: "Next 24 hours", week: "This week", future: "Future" };
const COLOR: Record<Bucket, { head: string; line: string; chip: string }> = {
  today: { head: "text-orange-700", line: "bg-orange-600", chip: "border-orange-400 bg-orange-50 text-orange-900" },
  week: { head: "text-emerald-700", line: "bg-emerald-600", chip: "border-emerald-400 bg-emerald-50 text-emerald-900" },
  future: { head: "text-indigo-700", line: "bg-indigo-500", chip: "border-indigo-300 bg-indigo-50 text-indigo-900" },
};

function detectBucket(text: string): Bucket {
  const t = text.toLowerCase();
  if (/\b(today|tonight|tomorrow|asap|urgent|right away|this morning|this afternoon)\b/.test(t)) return "today";
  if (/\b(someday|no rush|eventually|whenever|next month|next quarter|down the road|future)\b/.test(t)) return "future";
  return "week";
}

const ageLabel = (iso: string) => `${Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000))}d`;

type Op =
  | { kind: "add"; task: DocketTask }
  | { kind: "patch"; id: string; patch: Partial<DocketTask> }
  | { kind: "remove"; id: string };

function reduce(tasks: DocketTask[], op: Op): DocketTask[] {
  if (op.kind === "add") return [...tasks, op.task];
  if (op.kind === "remove") return tasks.filter((t) => t.id !== op.id);
  return tasks.map((t) => (t.id === op.id ? { ...t, ...op.patch } : t));
}

export function DocketBoard({
  tasks,
  people,
  meId,
  viewingId,
  chips,
  readOnly = false,
  inbox,
  closeItems = [],
}: {
  closeItems?: CloseDue[];
  tasks: DocketTask[];
  people: { id: string; name: string }[];
  meId: string;
  viewingId: string;
  /** Boards this person may switch between (admins: everyone; a viewer: themselves plus who they can see). */
  chips: { id: string; name: string }[];
  readOnly?: boolean;
  inbox?: React.ReactNode;
}) {
  const router = useRouter();
  const [optimistic, apply] = useOptimistic(tasks, reduce);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<Bucket | null>(null);
  const [assignee, setAssignee] = useState(viewingId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [reassigningId, setReassigningId] = useState<string | null>(null);
  const [overBucket, setOverBucket] = useState<Bucket | null>(null);
  const [listening, setListening] = useState(false);
  const [closedIds, setClosedIds] = useState<Set<string>>(new Set());

  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.name ?? "someone";
  const viewingOwn = viewingId === meId;
  const bucket = chosen ?? detectBucket(text);

  // Pick up tasks other people add while this page is open.
  useEffect(() => {
    const refresh = () => router.refresh();
    const timer = setInterval(refresh, 10 * 60000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [router]);

  function run(op: Op | null, action: () => Promise<{ error?: string }>) {
    setError(null);
    startTransition(async () => {
      if (op) apply(op);
      const r = await action();
      if (r.error) setError(r.error);
      router.refresh();
    });
  }

  function add(source: "typed" | "voice" = "typed") {
    const v = text.trim();
    if (!v) return;
    const target = assignee;
    run(
      {
        kind: "add",
        task: {
          id: `tmp-${Date.now()}`,
          text: v,
          bucket,
          done: false,
          kind: "✓",
          source,
          webLink: null,
          unseen: target !== meId,
          assigneeId: target,
          createdById: meId,
          createdAt: new Date().toISOString(),
        },
      },
      () => addDocketTask({ text: v, bucket, assigneeId: target, source }),
    );
    setText("");
    setChosen(null);
  }

  function voice() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setError("Voice input isn't supported in this browser. Try Chrome or Edge.");
      return;
    }
    const rec = new SR();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (ev: any) => {
      let t = "";
      for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript;
      setText(t);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    setListening(true);
    rec.start();
  }

  const mine = optimistic.filter((t) => t.assigneeId === viewingId);
  const unseen = viewingOwn ? mine.filter((t) => t.unseen && !t.done) : [];
  const unseenFrom = [...new Set(unseen.map((t) => (t.createdById && t.createdById !== meId ? nameOf(t.createdById) : null)).filter(Boolean))];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Docket{viewingOwn ? "" : ` · ${nameOf(viewingId)}`}</h1>
          <p className="mt-1 text-sm text-slate-500">Say it, type it, sort it. Anyone can add a task to anyone&apos;s docket.</p>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 font-mono text-xs text-slate-500">
          {new Date().toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" })}
        </span>
      </div>

      {chips.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {chips.map((p) => (
            <Link
              key={p.id}
              href={p.id === meId ? "/docket" : `/docket?person=${p.id}`}
              className={`rounded-full border px-3 py-1 text-sm ${p.id === viewingId ? "border-emerald-500 bg-emerald-50 font-semibold text-emerald-800" : "border-slate-200 bg-white text-slate-500 hover:text-slate-800"}`}
            >
              {p.name}
            </Link>
          ))}
        </div>
      )}

      {unseen.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-orange-400 bg-orange-50 px-4 py-2.5 text-sm font-semibold text-orange-900">
          <span>
            {unseen.length} new task{unseen.length === 1 ? "" : "s"}
            {unseenFrom.length > 0 && ` from ${unseenFrom.join(" and ")}`}
          </span>
          <button
            onClick={() => run({ kind: "patch", id: "*", patch: {} }, () => markDocketSeen(unseen.map((t) => t.id)))}
            className="rounded-lg bg-orange-600 px-3 py-1 text-xs font-semibold text-white hover:bg-orange-700"
          >
            Got it
          </button>
        </div>
      )}

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      {closeItems.filter((c) => !closedIds.has(c.id)).length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
            Month-end close
            <span className="rounded-full bg-slate-900 px-2 py-0.5 font-mono text-xs text-white">{closeItems.filter((c) => !closedIds.has(c.id)).length}</span>
            <span className="text-xs font-normal text-slate-400">tasks from the Close Tracker that are overdue, due today or due this week</span>
          </h2>
          {(["overdue", "today", "soon"] as const).map((when) => {
            const rows = closeItems.filter((c) => c.when === when && !closedIds.has(c.id));
            if (rows.length === 0) return null;
            const heading = when === "overdue" ? "Overdue" : when === "today" ? "Due today" : "Coming up (next 7 days)";
            const color = when === "overdue" ? "text-red-600" : when === "today" ? "text-orange-700" : "text-slate-500";
            return (
              <div key={when} className="mt-3">
                <h3 className={`text-xs font-semibold uppercase tracking-wide ${color}`}>
                  {heading} <span className="font-mono">({rows.length})</span>
                </h3>
                <ul className="mt-1 divide-y divide-slate-100">
                  {rows.map((c) => (
                    <li key={c.id} className="flex items-start gap-3 py-2">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        onChange={() => {
                          setClosedIds((s) => new Set(s).add(c.id));
                          startTransition(async () => {
                            await toggleChecklistItem(c.id, c.closeId, c.clientId, true);
                            router.refresh();
                          });
                        }}
                        className="mt-0.5 h-4 w-4 accent-emerald-700"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-900">
                          <Link href={`/close-tracker/${c.clientId}`} className="font-semibold hover:underline">
                            {c.clientName}
                          </Link>
                          <span className="text-slate-400"> · </span>
                          {c.title}
                        </p>
                        <p className="text-xs text-slate-400">
                          {c.phase} · {c.role} · due {new Date(c.dueDate + "T12:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric" })}
                        </p>
                        {c.emails.length > 0 && (
                          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
                            {c.emails.map((e) =>
                              e.webLink ? (
                                <a key={e.id} href={e.webLink} target="_blank" rel="noopener noreferrer" className="truncate text-emerald-700 underline" title={e.fromName}>
                                  ✉ {e.subject}
                                </a>
                              ) : (
                                <span key={e.id} className="truncate text-slate-500">
                                  ✉ {e.subject}
                                </span>
                              ),
                            )}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}

      {viewingOwn && inbox}

      {readOnly && <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-500">You can view {nameOf(viewingId)}&apos;s docket but not change it.</div>}

      {!readOnly && (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="Call the Nutri-Lawn client back, reply to Twist about the return…"
            className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="rounded-lg border border-slate-300 px-2 py-2 text-sm sm:w-44" title="Whose docket this goes on">
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id === meId ? "For me" : `For ${p.name}`}
              </option>
            ))}
          </select>
          <button onClick={voice} title="Add by voice" className={`rounded-lg border px-3 text-lg ${listening ? "animate-pulse border-orange-500 bg-orange-50" : "border-slate-300 hover:border-emerald-600"}`}>
            🎙
          </button>
          <button onClick={() => add()} disabled={!text.trim()} className="rounded-lg bg-emerald-700 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-40">
            Add
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>When&apos;s this due?</span>
          {BUCKETS.map((b) => (
            <button
              key={b}
              onClick={() => setChosen(b)}
              className={`rounded-full border px-3 py-1 text-sm ${bucket === b ? COLOR[b].chip : "border-slate-200 bg-slate-50 text-slate-500"}`}
            >
              {LABEL[b]}
            </button>
          ))}
        </div>
      </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {BUCKETS.map((b) => {
          const all = mine.filter((t) => t.bucket === b);
          const open = all.filter((t) => !t.done).length;
          const items = all.filter((t) => showDone || !t.done).sort((x, y) => x.createdAt.localeCompare(y.createdAt));
          return (
            <section
              key={b}
              onDragOver={(e) => {
                e.preventDefault();
                setOverBucket(b);
              }}
              onDragLeave={() => setOverBucket((o) => (o === b ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                const t = optimistic.find((x) => x.id === dragId);
                if (t && t.bucket !== b) run({ kind: "patch", id: t.id, patch: { bucket: b } }, () => updateDocketTask(t.id, { bucket: b }));
                setDragId(null);
                setOverBucket(null);
              }}
              className={`min-h-32 rounded-2xl border bg-slate-50 p-3 ${overBucket === b ? "border-emerald-500 bg-emerald-50" : "border-slate-200"}`}
            >
              <div className="flex items-center justify-between px-1 pb-2">
                <h2 className={`text-sm font-semibold ${COLOR[b].head}`}>{LABEL[b]}</h2>
                <span className="font-mono text-xs text-slate-400">{open}</span>
              </div>
              <div className={`mx-1 mb-3 h-[3px] rounded ${COLOR[b].line}`} />
              <div className="space-y-2">
                {items.length === 0 && <div className="py-4 text-center text-xs text-slate-400">Nothing here yet.</div>}
                {items.map((t) => (
                  <div
                    key={t.id}
                    draggable={!readOnly && editingId !== t.id}
                    onDragStart={(e) => {
                      setDragId(t.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", t.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverBucket(null);
                    }}
                    className={`flex cursor-grab items-start gap-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm ${t.done ? "opacity-55" : ""} ${dragId === t.id ? "opacity-40" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={t.done}
                      disabled={readOnly}
                      onChange={(e) => run({ kind: "patch", id: t.id, patch: { done: e.target.checked } }, () => updateDocketTask(t.id, { done: e.target.checked }))}
                      className="mt-1 h-4 w-4 cursor-pointer accent-emerald-700"
                      aria-label="Mark done"
                    />
                    <div className="min-w-0 flex-1">
                      {editingId === t.id ? (
                        <input
                          autoFocus
                          defaultValue={t.text}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            setEditingId(null);
                            if (v && v !== t.text) run({ kind: "patch", id: t.id, patch: { text: v } }, () => updateDocketTask(t.id, { text: v }));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          className="w-full rounded border border-emerald-600 bg-slate-50 px-1.5 py-1 text-sm focus:outline-none"
                        />
                      ) : (
                        <div onClick={() => !readOnly && setEditingId(t.id)} title={readOnly ? undefined : "Click to edit"} className={`cursor-text text-sm leading-snug [overflow-wrap:anywhere] ${t.done ? "line-through" : ""}`}>
                          {t.text}
                        </div>
                      )}
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                        <span>{t.kind}</span>
                        {t.webLink && (
                          <a href={t.webLink} target="_blank" rel="noopener noreferrer" className="underline">
                            open email
                          </a>
                        )}
                        {t.createdById && t.createdById !== t.assigneeId && <span>from {nameOf(t.createdById)}</span>}
                        {t.unseen && !t.done && (
                          <span className="rounded-full border border-orange-400 bg-orange-50 px-1.5 text-[10px] font-semibold text-orange-800">
                            {viewingOwn ? "New" : "Not seen yet"}
                          </span>
                        )}
                        <span className="ml-auto font-mono">{ageLabel(t.createdAt)}</span>
                      </div>
                      {reassigningId === t.id && (
                        <div className="mt-2 flex items-center gap-2 text-xs">
                          <span className="text-slate-500">Give to</span>
                          <select
                            autoFocus
                            defaultValue=""
                            onChange={(e) => {
                              const to = e.target.value;
                              if (!to) return;
                              setReassigningId(null);
                              run({ kind: "patch", id: t.id, patch: { assigneeId: to, createdById: meId, unseen: to !== meId } }, () => reassignDocketTask(t.id, to));
                            }}
                            className="rounded border border-slate-300 px-1.5 py-1"
                          >
                            <option value="">Choose a person…</option>
                            {people
                              .filter((p) => p.id !== t.assigneeId)
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.id === meId ? "Me" : p.name}
                                </option>
                              ))}
                          </select>
                          <button onClick={() => setReassigningId(null)} className="text-slate-400 hover:text-slate-700">
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                    <div className={`flex shrink-0 gap-0.5 text-slate-400 ${readOnly ? "hidden" : ""}`}>
                      {BUCKETS.filter((x) => x !== t.bucket).map((x) => (
                        <button
                          key={x}
                          title={`Move to ${LABEL[x]}`}
                          onClick={() => run({ kind: "patch", id: t.id, patch: { bucket: x } }, () => updateDocketTask(t.id, { bucket: x }))}
                          className="h-6 w-6 rounded hover:bg-slate-100 hover:text-slate-700"
                        >
                          {x === "today" ? "⏫" : x === "future" ? "⏬" : "↔"}
                        </button>
                      ))}
                      <button
                        title="Give to someone else"
                        onClick={() => setReassigningId(reassigningId === t.id ? null : t.id)}
                        className="h-6 w-6 rounded hover:bg-slate-100 hover:text-slate-700"
                      >
                        👤
                      </button>
                      <button
                        title="Delete"
                        onClick={() => run({ kind: "remove", id: t.id }, () => deleteDocketTask(t.id))}
                        className="h-6 w-6 rounded hover:bg-slate-100 hover:text-red-600"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>

      <div className="flex justify-between">
        <button onClick={() => setShowDone(!showDone)} className="text-xs text-slate-500 underline hover:text-slate-800">
          {showDone ? "Hide completed" : "Show completed"}
        </button>
        <span className="font-mono text-xs text-slate-400">synced · updates when you return to this tab</span>
      </div>
    </div>
  );
}
