"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acceptSuggestion, addFromSearch, dismissSuggestion, disconnectOutlook, fileToClient, forwardFromSearch, forwardSuggestion, scanNow, searchInbox } from "./inbox-actions";
import type { MailItem } from "@/lib/microsoft";
import type { Bucket } from "./actions";

export interface Suggestion {
  id: string;
  fromName: string;
  subject: string;
  receivedAt: string | null;
  webLink: string | null;
  text: string;
  bucket: Bucket;
  fromEmail: string;
  clientId: string | null;
  filedClientId: string | null;
}

export interface Connection {
  email: string | null;
  lastScanAt: string | null;
  error: string | null;
}

const BUCKETS: Bucket[] = ["today", "week", "future"];
const LABEL: Record<Bucket, string> = { today: "Next 24 hours", week: "This week", future: "Future" };
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" }) : "");

export function InboxPanel({
  configured,
  connection,
  suggestions,
  notice,
  people,
  meId,
  clients,
}: {
  people: { id: string; name: string }[];
  clients: { id: string; name: string }[];
  meId: string;
  configured: boolean;
  connection: Connection | null;
  suggestions: Suggestion[];
  notice: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(notice);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<(MailItem & { clientId: string | null })[] | null>(null);
  const [searching, setSearching] = useState(false);

  const run = (fn: () => Promise<{ error?: string } | { message: string }>) =>
    startTransition(async () => {
      const r = await fn();
      if ("error" in r && r.error) setMessage(r.error);
      else if ("message" in r) setMessage(r.message);
      router.refresh();
    });

  if (!configured) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
        Inbox suggestions aren&apos;t switched on yet: the Microsoft sign-in details haven&apos;t been added to the Hub.
      </div>
    );
  }

  if (!connection) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Connect your Outlook</h2>
          <p className="mt-0.5 max-w-xl text-xs text-slate-500">
            Docket can read your inbox once a morning and suggest the emails that are waiting on you, so you can add them as tasks in one click. It only
            moves or forwards an email when you click a button (File to a client folder, or forward). It never deletes anything. Only you see your suggestions.
          </p>
          {message && <p className="mt-2 text-xs text-orange-700">{message}</p>}
        </div>
        <a href="/api/microsoft/connect" className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800">
          Connect Outlook
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <details open={suggestions.length > 0} className="rounded-xl border border-slate-200 bg-white p-4">
        <summary className="flex cursor-pointer flex-wrap items-center gap-3 text-sm font-semibold text-slate-900">
          From your inbox
          <span className="rounded-full bg-emerald-700 px-2 py-0.5 font-mono text-xs text-white">{suggestions.length}</span>
          <span className="text-xs font-normal text-slate-400">emails that look like they&apos;re waiting on you</span>
          <span className="ml-auto flex items-center gap-2" onClick={(e) => e.preventDefault()}>
            <button
              disabled={pending}
              onClick={() => run(scanNow)}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {pending ? "Checking…" : "✉ Check inbox now"}
            </button>
          </span>
        </summary>

        {message && <p className="mt-2 text-xs text-slate-600">{message}</p>}
        {connection.error && <p className="mt-2 text-xs text-red-600">Last check failed: {connection.error}. If it keeps happening, reconnect Outlook below.</p>}

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {suggestions.length === 0 && <p className="col-span-full py-2 text-xs text-slate-400">Nothing waiting. Your inbox is checked every weekday morning, or press Check inbox now.</p>}
          {suggestions.map((s) => (
            <SuggestionCard key={s.id} s={s} run={run} pending={pending} people={people} meId={meId} clients={clients} />
          ))}
        </div>

        <p className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-400">
          <span>
            Connected as {connection.email ?? "your Outlook"}
            {connection.lastScanAt && ` · last checked ${new Date(connection.lastScanAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}`}
          </span>
          <a href="/api/microsoft/connect" className="underline hover:text-slate-700">
            Reconnect Outlook
          </a>
          <button
            onClick={() => confirm("Disconnect Outlook? Your pending suggestions are removed. Tasks you already added stay.") && run(disconnectOutlook)}
            className="underline hover:text-slate-700"
          >
            Disconnect
          </button>
        </p>
      </details>

      <details className="rounded-xl border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">
          Search your inbox <span className="text-xs font-normal text-slate-400">to pull in an email the daily check skipped</span>
        </summary>
        <div className="mt-3 flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key !== "Enter") return;
              setSearching(true);
              const r = await searchInbox(query);
              setSearching(false);
              if (r.error) setMessage(r.error);
              else setResults(r.items ?? []);
            }}
            placeholder="Sender name, subject or keyword, then press Enter…"
            className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <span className="self-center text-xs text-slate-400">{searching ? "Searching…" : ""}</span>
        </div>
        {results && results.length === 0 && <p className="mt-2 text-xs text-slate-400">No emails matched.</p>}
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {results?.map((m) => (
            <SearchCard key={m.id} m={m} run={run} pending={pending} people={people} meId={meId} clients={clients} onAdded={() => setResults((r) => r?.filter((x) => x.id !== m.id) ?? null)} />
          ))}
        </div>
      </details>
    </div>
  );
}

function AssignPick({ people, meId, value, onChange }: { people: { id: string; name: string }[]; meId: string; value: string; onChange: (id: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-xs" title="Whose docket this goes on">
      <option value={meId}>For me</option>
      {people
        .filter((p) => p.id !== meId)
        .map((p) => (
          <option key={p.id} value={p.id}>
            For {p.name}
          </option>
        ))}
    </select>
  );
}

function SuggestionCard({
  s,
  run,
  pending,
  people,
  meId,
  clients,
}: {
  s: Suggestion;
  run: (fn: () => Promise<{ error?: string }>) => void;
  pending: boolean;
  people: { id: string; name: string }[];
  clients: { id: string; name: string }[];
  meId: string;
}) {
  const [text, setText] = useState(s.text);
  const [bucket, setBucket] = useState<Bucket>(s.bucket);
  const [assignee, setAssignee] = useState(meId);
  const [forward, setForward] = useState(true);
  const [note, setNote] = useState("");
  const toName = people.find((p) => p.id === assignee)?.name;
  const others = assignee !== meId;
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex justify-between gap-2 text-xs text-slate-500">
        <span className="truncate">{s.fromName}</span>
        <span className="shrink-0">{fmt(s.receivedAt)}</span>
      </div>
      <input value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm" />
      {s.webLink && (
        <a href={s.webLink} target="_blank" rel="noopener noreferrer" className="truncate text-xs text-slate-500 underline" title={s.subject}>
          Open email →
        </a>
      )}
      <div className="flex flex-wrap gap-2">
        <select value={bucket} onChange={(e) => setBucket(e.target.value as Bucket)} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
          {BUCKETS.map((b) => (
            <option key={b} value={b}>
              {LABEL[b]}
            </option>
          ))}
        </select>
        <AssignPick people={people} meId={meId} value={assignee} onChange={setAssignee} />
        <button
          disabled={pending}
          onClick={() => run(() => (others && forward ? forwardSuggestion(s.id, assignee, bucket, text, note) : acceptSuggestion(s.id, bucket, text, assignee)))}
          className="rounded-md bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {!others ? "Add as task" : forward ? `Give to ${toName ?? "them"} + forward` : `Give to ${toName ?? "them"}`}
        </button>
        <button disabled={pending} onClick={() => run(() => dismissSuggestion(s.id))} className="rounded-md border border-slate-300 px-3 py-1 text-xs text-slate-500 hover:border-red-400 hover:text-red-600 disabled:opacity-50">
          Dismiss
        </button>
      </div>
      <FileControl clients={clients} suggested={s.clientId} filed={s.filedClientId} pending={pending} file={(clientId) => run(() => fileToClient({ suggestionId: s.id, clientId }))} />
      {others && (
        <div className="space-y-1.5 text-xs text-slate-600">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={forward} onChange={(e) => setForward(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-700" />
            Also forward the email to {toName} from my Outlook
          </label>
          {forward && (
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)" className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs" />
          )}
        </div>
      )}
    </div>
  );
}

function SearchCard({
  m,
  run,
  pending,
  people,
  meId,
  clients,
  onAdded,
}: {
  m: MailItem & { clientId: string | null };
  clients: { id: string; name: string }[];
  run: (fn: () => Promise<{ error?: string }>) => void;
  pending: boolean;
  people: { id: string; name: string }[];
  meId: string;
  onAdded: () => void;
}) {
  const [text, setText] = useState(`Reply to ${m.fromName}: ${m.subject}`);
  const [bucket, setBucket] = useState<Bucket>("week");
  const [assignee, setAssignee] = useState(meId);
  const [forward, setForward] = useState(true);
  const [note, setNote] = useState("");
  const toName = people.find((p) => p.id === assignee)?.name;
  const others = assignee !== meId;
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div className="flex justify-between gap-2 text-xs text-slate-500">
        <span className="truncate">{m.fromName}</span>
        <span className="shrink-0">{fmt(m.receivedAt)}</span>
      </div>
      <input value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm" />
      {m.webLink && (
        <a href={m.webLink} target="_blank" rel="noopener noreferrer" className="truncate text-xs text-slate-500 underline">
          Open email →
        </a>
      )}
      <div className="flex flex-wrap gap-2">
        <select value={bucket} onChange={(e) => setBucket(e.target.value as Bucket)} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
          {BUCKETS.map((b) => (
            <option key={b} value={b}>
              {LABEL[b]}
            </option>
          ))}
        </select>
        <AssignPick people={people} meId={meId} value={assignee} onChange={setAssignee} />
        <button
          disabled={pending}
          onClick={() => {
            run(() =>
              others && forward
                ? forwardFromSearch({ messageId: m.id, toId: assignee, bucket, text, note, fromEmail: m.fromEmail })
                : addFromSearch({ text, bucket, fromEmail: m.fromEmail, webLink: m.webLink, assigneeId: assignee }),
            );
            onAdded();
          }}
          className="rounded-md bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {!others ? "Add as task" : forward ? `Give to ${toName ?? "them"} + forward` : `Give to ${toName ?? "them"}`}
        </button>
      </div>
      <FileControl clients={clients} suggested={m.clientId} filed={null} pending={pending} file={(clientId) => run(() => fileToClient({ messageId: m.id, fromEmail: m.fromEmail, clientId }))} />
      {others && (
        <div className="space-y-1.5 text-xs text-slate-600">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={forward} onChange={(e) => setForward(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-700" />
            Also forward the email to {toName} from my Outlook
          </label>
          {forward && <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)" className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs" />}
        </div>
      )}
    </div>
  );
}

/** "File to <client>": moves the email into Inbox > Clients > <client> in your Outlook. Nothing moves until clicked. */
function FileControl({ clients, suggested, filed, pending, file }: { clients: { id: string; name: string }[]; suggested: string | null; filed: string | null; pending: boolean; file: (clientId: string) => void }) {
  const [clientId, setClientId] = useState(suggested ?? "");
  const nameOf = (id: string | null) => clients.find((c) => c.id === id)?.name;
  if (filed) return <p className="text-xs text-emerald-700">Filed to {nameOf(filed) ?? "client folder"}</p>;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2">
      <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="min-w-0 max-w-[11rem] rounded-md border border-slate-300 px-2 py-1 text-xs" title={suggested ? "Best guess from the sender and subject" : "Pick the client"}>
        <option value="">File under…</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <button
        disabled={pending || !clientId}
        onClick={() => file(clientId)}
        className="rounded-md border border-emerald-700 px-3 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"
      >
        {clientId ? `📁 File to ${nameOf(clientId) ?? "client"}` : "📁 File"}
      </button>
    </div>
  );
}
