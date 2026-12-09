"use client";

import { useState } from "react";
import { sortBacklogBatch } from "./actions";

type Counts = { needs_me: number; delegate: number; fyi: number; low: number };

export function BacklogButton({ enabled }: { enabled: boolean }) {
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tot, setTot] = useState<Counts>({ needs_me: 0, delegate: 0, fyi: 0, low: 0 });

  async function go() {
    if (!confirm("Sort every email in your Inbox now? It labels them, saves reply drafts for mail from the last 14 days, and files FYI and Low mail only if you've ticked that option. Nothing is sent or deleted.")) return;
    setRunning(true);
    setMsg("Starting…");
    const sum: Counts = { needs_me: 0, delegate: 0, fyi: 0, low: 0 };
    let done = 0;
    let skipped = 0;
    try {
      for (let i = 0; i < 80; i++) {
        const r = await sortBacklogBatch();
        if (!r.ok) {
          setMsg(`Stopped: ${r.error ?? "something went wrong"}. ${done} emails sorted so far; run it again to continue.`);
          return;
        }
        done += r.processed;
        skipped = Math.max(skipped, r.skippedAnswered);
        if (r.counts) for (const k of Object.keys(sum) as (keyof Counts)[]) sum[k] += r.counts[k];
        setTot({ ...sum });
        if (r.remaining === 0) {
          setMsg(`Done. Sorted ${done} emails${skipped ? `; left ${skipped} you've already replied to where they are` : ""}.`);
          return;
        }
        if (r.processed === 0) {
          setMsg(`Stopped: ${r.remaining} emails couldn't be sorted this time. Run it again in a minute.`);
          return;
        }
        setMsg(`Sorted ${done} so far, ${r.remaining} to go…`);
      }
      setMsg(`Sorted ${done} emails. There are more: run it again to continue.`);
    } catch (e) {
      setMsg(`Stopped: ${e instanceof Error ? e.message : "the connection dropped"}. ${done} emails sorted so far; run it again to continue.`);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="mt-8 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-900">Sort my whole inbox</h2>
      <p className="mt-1 text-xs text-slate-500">
        The daily check only looks at the last few days. This goes through everything still in your Inbox, a few at a time, and leaves emails you&apos;ve already replied to where they are.
        Reply drafts are only saved for mail from the last 14 days. It can take several minutes: keep this page open until it says Done. Save your settings above first.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button disabled={running || !enabled} onClick={go} className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50">
          {running ? "Sorting…" : "Sort my whole inbox now"}
        </button>
        {!enabled && <span className="text-xs text-slate-400">Turn on and save &quot;Sort my inbox&quot; first.</span>}
        {msg && <span className="text-xs text-slate-700">{msg}</span>}
      </div>
      {(tot.needs_me + tot.delegate + tot.fyi + tot.low) > 0 && (
        <p className="mt-2 text-xs text-slate-500">Needs Me {tot.needs_me} · Delegate {tot.delegate} · FYI {tot.fyi} · Low {tot.low}</p>
      )}
    </div>
  );
}
