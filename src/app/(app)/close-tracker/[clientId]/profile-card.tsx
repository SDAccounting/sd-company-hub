"use client";

import { useState, useTransition } from "react";
import { saveReviewProfile } from "../edit-actions";

/** The client's month-end review profile: what to skip, expected payments, tax habits. Claude applies it every time the review runs. */
export function ProfileCard({ clientId, initial }: { clientId: string; initial: string }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const dirty = text !== saved;

  return (
    <details className="rounded-xl border border-slate-200 bg-white p-5" open={!saved}>
      <summary className="cursor-pointer text-sm font-medium text-slate-700">
        Month-end review profile {saved ? "" : "(none yet: the first review will write one for you to paste here)"}
      </summary>
      <p className="mt-2 text-xs text-slate-500">
        What to skip, expected recurring payments, tax habits and known exceptions for this client. The review button sends this to Claude every time.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={14}
        className="mt-3 w-full rounded-md border border-slate-300 p-2 font-mono text-xs"
        placeholder="Paste the profile text Claude gives you at the end of the first review."
      />
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          disabled={!dirty || pending}
          onClick={() =>
            start(async () => {
              const r = await saveReviewProfile(clientId, text);
              setError(r.error ?? null);
              if (!r.error) setSaved(text);
            })
          }
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40"
        >
          {pending ? "Saving…" : "Save profile"}
        </button>
        {error && <span className="text-xs text-red-600">{error}</span>}
        {!dirty && saved && <span className="text-xs text-emerald-600">Saved</span>}
      </div>
    </details>
  );
}
