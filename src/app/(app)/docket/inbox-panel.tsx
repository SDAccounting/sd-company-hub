"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { acceptSuggestion, addFromSearch, dismissSuggestion, disconnectOutlook, emailBody, attachEmailToTask, clearFiledSuggestions, fileAllSuggested, fileEmail, fileMany, forwardFromSearch, listCloseTasks, forwardSuggestion, listMyFolders, scanFiling, scanNow, searchInbox, setAutoFile, skipQueued, syncFromOutlook, type CloseTaskOption, type FileTarget, type FolderGuess } from "./inbox-actions";
import type { MailItem, OutlookFolder } from "@/lib/microsoft";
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
  toText: string;
  clientId: string | null;
  filedPath: string | null;
  folder: FolderGuess;
}

export interface Connection {
  email: string | null;
  lastScanAt: string | null;
  error: string | null;
  autoFile: boolean;
  backlogDone: boolean;
}

export interface FilingRow {
  id: string;
  toText: string;
  fromName: string;
  subject: string;
  receivedAt: string | null;
  webLink: string | null;
  folder: { id: string | null; path: string } | null;
  clientId: string | null;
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
  filing,
}: {
  filing: FilingRow[];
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
  const [results, setResults] = useState<(MailItem & { clientId: string | null; folder: FolderGuess })[] | null>(null);
  const [folders, setFolders] = useState<OutlookFolder[] | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  // The folder list is re-read every time a folder picker opens (at most every 5 seconds), so a folder made a moment ago is found.
  const [foldersAt, setFoldersAt] = useState(0);
  const loadFolders = async () => {
    if (folders && Date.now() - foldersAt < 5000) return;
    const r = await listMyFolders();
    if (r.error) setFolderError(r.error);
    else {
      setFolderError(null);
      setFolders(r.folders ?? []);
      setFoldersAt(Date.now());
    }
  };
  const [searching, setSearching] = useState(false);
  const [sel, setSel] = useState<Record<string, FileTarget>>({});
  const selIds = Object.keys(sel).filter((id) => suggestions.some((s) => s.id === id && !s.filedPath));
  const toggleSel = (id: string, target: FileTarget | null) =>
    setSel((cur) => {
      const next = { ...cur };
      if (target) next[id] = target;
      else delete next[id];
      return next;
    });
  const guessTarget = (s: Suggestion): FileTarget | null => (s.folder ? { kind: "folder", id: s.folder.id, path: s.folder.path } : s.clientId ? { kind: "client", clientId: s.clientId } : null);
  const fileSelected = () =>
    run(async () => {
      const items = selIds.map((id) => ({ suggestionId: id, target: sel[id] }));
      let done = 0;
      let failed = 0;
      for (let k = 0; k < items.length; k += 8) {
        const r = await fileMany(items.slice(k, k + 8));
        done += r.done;
        failed += r.failed;
        if (r.error) return { error: `Filed ${done}. ${r.error}` };
      }
      setSel({});
      return { message: `Filed ${done} email${done === 1 ? "" : "s"}${failed ? `, ${failed} couldn't be filed` : ""}.` };
    });

  const run = (fn: () => Promise<{ error?: string } | { message: string }>, onOk?: () => void) =>
    startTransition(async () => {
      const r = await fn();
      if ("error" in r && r.error) setMessage(r.error);
      else {
        if ("message" in r) setMessage(r.message);
        onOk?.();
      }
      router.refresh();
    });

  // Opening the Docket quietly clears whatever you filed or deleted yourself in Outlook (at most every 3 minutes).
  const connected = !!connection;
  useEffect(() => {
    if (!configured || !connected) return;
    const last = Number(sessionStorage.getItem("docketSyncAt") ?? 0);
    if (Date.now() - last < 180000) return;
    sessionStorage.setItem("docketSyncAt", String(Date.now()));
    syncFromOutlook()
      .then((r) => {
        if (r.cleared > 0) {
          setMessage(`Cleared ${r.cleared} email${r.cleared === 1 ? "" : "s"} you already filed or deleted in Outlook.`);
          router.refresh();
        }
      })
      .catch(() => null);
  }, [configured, connected, router]);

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
      {message && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-800">
          <span>{message}</span>
          <button onClick={() => setMessage(null)} className="text-xs text-slate-400 hover:text-slate-700">
            Dismiss
          </button>
        </div>
      )}
      <details open={suggestions.length > 0} className="rounded-xl border border-slate-200 bg-white p-4">
        <summary className="flex cursor-pointer flex-wrap items-center gap-3 text-sm font-semibold text-slate-900">
          From your inbox
          <span className="rounded-full bg-emerald-700 px-2 py-0.5 font-mono text-xs text-white">{suggestions.length}</span>
          <span className="text-xs font-normal text-slate-400">emails that look like they&apos;re waiting on you</span>
          <a href="/docket/triage" className="ml-auto text-xs font-medium text-emerald-800 underline hover:text-emerald-950">
            Inbox triage settings
          </a>
          <span className="flex items-center gap-2" onClick={(e) => e.preventDefault()}>
            <button
              disabled={pending}
              onClick={() => run(scanNow)}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {pending ? "Checking…" : "✉ Check inbox now"}
            </button>
          </span>
        </summary>

        {connection.error && <p className="mt-2 text-xs text-red-600">Last check failed: {connection.error}. If it keeps happening, reconnect Outlook below.</p>}

        {suggestions.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              disabled={pending}
              onClick={() => {
                const all: Record<string, FileTarget> = {};
                for (const s of suggestions) {
                  const t = !s.filedPath && s.folder?.path !== "Deleted Items" ? guessTarget(s) : null;
                  if (t) all[s.id] = t;
                }
                setSel(all);
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Select all with a folder
            </button>
            {selIds.length > 0 && (
              <>
                <button disabled={pending} onClick={() => setSel({})} className="text-xs text-slate-500 underline hover:text-slate-800">
                  Clear selection
                </button>
                <button
                  disabled={pending}
                  onClick={fileSelected}
                  className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {pending ? "Filing…" : `📁 File ${selIds.length} selected`}
                </button>
              </>
            )}
            <button
              disabled={pending}
              onClick={() => run(clearFiledSuggestions)}
              className="ml-auto rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              title="Removes cards whose email is no longer in your Inbox (filed, moved or deleted), so only what still needs you is left"
            >
              ↻ Refresh and clear filed or moved
            </button>
          </div>
        )}

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {suggestions.length === 0 && <p className="col-span-full py-2 text-xs text-slate-400">Nothing waiting. Your inbox is checked every weekday morning, or press Check inbox now.</p>}
          {suggestions.map((s) => (
            <SuggestionCard key={s.id} s={s} selected={s.id in sel} onSelect={(t) => toggleSel(s.id, t)} run={run} pending={pending} people={people} meId={meId} clients={clients} folders={folders} folderError={folderError} loadFolders={loadFolders} />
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
          <a href="/docket/triage" className="underline hover:text-slate-700">
            Inbox triage settings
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
          Search your inbox <span className="text-xs font-normal text-slate-400">anything still in your Inbox, however old</span>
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
        {results && results.length === 0 && <p className="mt-2 text-xs text-slate-400">No emails in your Inbox matched.</p>}
        {results && results.length > 0 && <p className="mt-2 text-xs text-slate-400">{results.length >= 100 ? "Showing the 100 newest matches. Add more words to narrow it." : `${results.length} match${results.length === 1 ? "" : "es"} in your Inbox, newest first.`}</p>}
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {results?.map((m) => (
            <SearchCard key={m.id} m={m} run={run} pending={pending} people={people} meId={meId} clients={clients} folders={folders} folderError={folderError} loadFolders={loadFolders} onAdded={() => setResults((r) => r?.filter((x) => x.id !== m.id) ?? null)} />
          ))}
        </div>
      </details>

      <FilingPanel rows={filing} connection={connection} clients={clients} folders={folders} folderError={folderError} loadFolders={loadFolders} pending={pending} run={run} />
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
  selected,
  onSelect,
  run,
  pending,
  people,
  meId,
  clients,
  folders,
  folderError,
  loadFolders,
}: {
  s: Suggestion;
  selected: boolean;
  onSelect: (target: FileTarget | null) => void;
  run: (fn: () => Promise<{ error?: string }>) => void;
  pending: boolean;
  people: { id: string; name: string }[];
  clients: { id: string; name: string }[];
  folders: OutlookFolder[] | null;
  folderError: string | null;
  loadFolders: () => Promise<void>;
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
        <span className="truncate" title={s.fromEmail}>
          {s.fromName}
          {s.toText ? <span className="text-slate-400"> → {s.toText}</span> : null}
        </span>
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
      <EmailBody id={{ suggestionId: s.id }} />
      <FileControl batch={{ checked: selected, onToggle: onSelect }} clients={clients} suggestedClient={s.clientId} suggestedFolder={s.folder} filed={s.filedPath} folders={folders} folderError={folderError} loadFolders={loadFolders} pending={pending} file={(target) => run(() => fileEmail({ suggestionId: s.id, target }))} />
      <AttachControl clients={clients} suggestedClient={s.clientId} pending={pending} attach={(itemId, alsoFile) => run(() => attachEmailToTask({ suggestionId: s.id, itemId, alsoFile }))} />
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
  folders,
  folderError,
  loadFolders,
  onAdded,
}: {
  m: MailItem & { clientId: string | null; folder: FolderGuess };
  clients: { id: string; name: string }[];
  folders: OutlookFolder[] | null;
  folderError: string | null;
  loadFolders: () => Promise<void>;
  run: (fn: () => Promise<{ error?: string }>, onOk?: () => void) => void;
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
        <span className="truncate" title={m.fromEmail}>
          {m.fromName}
          {m.to ? <span className="text-slate-400"> → {m.to}</span> : null}
        </span>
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
      <EmailBody id={{ messageId: m.id }} />
      <FileControl clients={clients} suggestedClient={m.clientId} suggestedFolder={m.folder} filed={null} folders={folders} folderError={folderError} loadFolders={loadFolders} pending={pending} file={(target) => run(() => fileEmail({ messageId: m.id, fromEmail: m.fromEmail, target }), onAdded)} />
      <AttachControl clients={clients} suggestedClient={m.clientId} pending={pending} attach={(itemId, alsoFile) => run(() => attachEmailToTask({ email: { messageId: m.id, subject: m.subject, fromName: m.fromName, fromEmail: m.fromEmail, webLink: m.webLink, receivedAt: m.receivedAt }, itemId, alsoFile }), onAdded)} />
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

/** "Show email": reads the body from Outlook on demand, so what the email was about is visible without leaving the Docket. */
function EmailBody({ id }: { id: { messageId?: string; suggestionId?: string; queueId?: string } }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && text === null) {
      const r = await emailBody(id);
      if (r.error) setErr(r.error);
      else setText(r.body ?? "");
    }
  };
  return (
    <div>
      <button onClick={toggle} className="text-xs text-slate-500 underline hover:text-slate-800">
        {open ? "Hide email" : "Show email"}
      </button>
      {open && (
        <div className="mt-1 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-white p-2 text-xs text-slate-700">
          {err ? <span className="text-red-600">{err}</span> : text === null ? "Loading…" : text}
        </div>
      )}
    </div>
  );
}

/**
 * "File to…": moves the email into a folder in YOUR Outlook. Nothing moves until you click.
 * Pick the suggestion, search any of your Outlook folders (Leads, client folders, anything),
 * pick a client's folder, or make a new sub-folder (e.g. a new lead under Leads).
 */
function FileControl({
  batch,
  clients,
  suggestedClient,
  suggestedFolder,
  filed,
  folders,
  folderError,
  loadFolders,
  pending,
  file,
}: {
  /** Lets a card be ticked for "File selected". The ticked folder follows any change to the choice. */
  batch?: { checked: boolean; onToggle: (target: FileTarget | null) => void };
  clients: { id: string; name: string }[];
  suggestedClient: string | null;
  suggestedFolder: FolderGuess;
  filed: string | null;
  folders: OutlookFolder[] | null;
  folderError: string | null;
  loadFolders: () => Promise<void>;
  pending: boolean;
  file: (target: FileTarget) => void;
}) {
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? "client";
  const initial: { label: string; target: FileTarget } | null = suggestedFolder
    ? { label: suggestedFolder.path, target: { kind: "folder", id: suggestedFolder.id, path: suggestedFolder.path } }
    : suggestedClient
      ? { label: "Inbox/Customers/" + clientName(suggestedClient), target: { kind: "client", clientId: suggestedClient } }
      : null;
  const [choice, setChoice] = useState(initial);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [parentId, setParentId] = useState("");
  const choiceKey = choice ? JSON.stringify(choice.target) : "";
  useEffect(() => {
    if (batch?.checked && choice) batch.onToggle(choice.target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choiceKey]);

  if (filed) return <p className="text-xs text-emerald-700">Filed to {filed}</p>;

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const folderHits = (folders ?? []).filter((f) => hit(f.path)).slice(0, 12);
  const key = (x: string) => x.toLowerCase().normalize("NFD").split("&").join(" and ").replace(/[^a-z0-9]+/g, " ").trim();
  // Where a client's mail would go: the matching folder already inside Inbox/Customers, else a new one there (same rule the server uses).
  const customerPath = (name: string) => {
    const want = key(name);
    const kids = (folders ?? []).filter((f) => f.path.startsWith("Inbox/Customers/") && f.path.split("/").length === 3).map((f) => f.path);
    const hit = kids.find((k) => key(k.split("/")[2]) === want) ?? kids.find((k) => { const n = key(k.split("/")[2]); return n.length >= 5 && want.length >= 5 && (n.includes(want) || want.includes(n)); });
    return hit ? { path: hit, isNew: false } : { path: "Inbox/Customers/" + name, isNew: true };
  };
  const clientHits = q.trim() ? clients.filter((c) => hit(c.name)).slice(0, 4) : [];
  const guessParent = (folders ?? []).find((f) => /(^|\/)leads$/i.test(f.path)) ?? (folders ?? []).find((f) => f.path === "Inbox");
  const parent = (folders ?? []).find((f) => f.id === parentId) ?? guessParent;

  const pick = (label: string, target: FileTarget) => {
    setChoice({ label, target });
    setOpen(false);
    setQ("");
  };

  return (
    <div className="space-y-1.5 border-t border-slate-200 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {batch && choice && (
          <input
            type="checkbox"
            checked={batch.checked}
            onChange={(e) => batch.onToggle(e.target.checked ? choice.target : null)}
            className="h-4 w-4 accent-emerald-700"
            title="Tick to file this one with the others"
          />
        )}
        <button
          disabled={pending || !choice}
          onClick={() => choice && file(choice.target)}
          className="max-w-full truncate rounded-md border border-emerald-700 px-3 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"
          title={choice?.label}
        >
          {choice ? (choice.label === "Deleted Items" ? "🗑 Move to Deleted Items" : "📁 File to " + choice.label.replace(/^Inbox\//, "")) : "📁 File to…"}
        </button>
        <button
          onClick={() => {
            setOpen((o) => !o);
            void loadFolders();
          }}
          className="text-xs text-slate-500 underline hover:text-slate-800"
        >
          {open ? "Close" : choice ? "Wrong folder?" : "Choose folder"}
        </button>
        <button
          disabled={pending}
          onClick={() => file({ kind: "folder", id: "deleteditems", path: "Deleted Items" })}
          className="ml-auto text-xs text-slate-400 hover:text-red-600 disabled:opacity-40"
          title="Moves the email to Deleted Items in Outlook and clears it from the Docket"
        >
          🗑 Delete
        </button>
      </div>
      {open && (
        <div className="space-y-2 rounded-lg border border-slate-300 bg-white p-2">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Type to search your Outlook folders or clients…"
            className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs"
          />
          {folderError && <p className="text-xs text-red-600">{folderError}</p>}
          {!folders && !folderError && <p className="text-xs text-slate-400">Loading your folders…</p>}
          <div className="max-h-48 space-y-0.5 overflow-y-auto">
            {folderHits.map((f) => (
              <button key={f.id} onClick={() => pick(f.path, { kind: "folder", id: f.id, path: f.path })} className="block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-emerald-50" title={f.path}>
                📁 {f.path}
              </button>
            ))}
            {clientHits.map((c) => (
              <button key={c.id} onClick={() => pick(customerPath(c.name).path, { kind: "client", clientId: c.id })} className="block w-full truncate rounded px-2 py-1 text-left text-xs hover:bg-emerald-50" title="Files the email and links the sender to this Hub client">
                👤 {c.name} (Hub client) → {customerPath(c.name).path}{customerPath(c.name).isNew ? " (new folder)" : ""}
              </button>
            ))}
            {folders && folderHits.length === 0 && clientHits.length === 0 && <p className="px-2 py-1 text-xs text-slate-400">No folder matches.</p>}
          </div>
          {q.trim() && folders && (
            <div className="space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-600">
              <p>
                Or make a new folder <span className="font-semibold">&ldquo;{q.trim()}&rdquo;</span> inside:
              </p>
              <select value={parent?.id ?? ""} onChange={(e) => setParentId(e.target.value)} className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs">
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.path}
                  </option>
                ))}
              </select>
              <button
                disabled={!parent}
                onClick={() => parent && pick(parent.path + "/" + q.trim(), { kind: "new", parentId: parent.id, parentPath: parent.path, name: q.trim() })}
                className="rounded-md border border-slate-400 px-2 py-1 text-xs font-semibold hover:bg-slate-50 disabled:opacity-40"
              >
                ＋ Use new folder
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** "Attach to a month-end close task": pick the client, then one of its open close tasks. */
function AttachControl({ clients, suggestedClient, pending, attach }: { clients: { id: string; name: string }[]; suggestedClient: string | null; pending: boolean; attach: (itemId: string, alsoFile: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [clientId, setClientId] = useState(suggestedClient ?? "");
  const [items, setItems] = useState<CloseTaskOption[] | null>(null);
  const [monthLabel, setMonthLabel] = useState("");
  const [itemId, setItemId] = useState("");
  const [alsoFile, setAlsoFile] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = async (id: string) => {
    setItems(null);
    setItemId("");
    setErr(null);
    if (!id) return;
    const r = await listCloseTasks(id);
    if (r.error) setErr(r.error);
    else {
      setItems(r.items ?? []);
      setMonthLabel(r.monthLabel ?? "");
    }
  };
  const phases = [...new Set((items ?? []).map((i) => i.phase))];

  return (
    <div className="space-y-1.5 border-t border-slate-200 pt-2">
      <button
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && clientId && !items) void load(clientId);
        }}
        className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
      >
        {open ? "Close" : "📎 Attach to a month-end close task"}
      </button>
      {open && (
        <div className="space-y-1.5 rounded-lg border border-slate-300 bg-white p-2 text-xs">
          <select
            value={clientId}
            onChange={(e) => {
              setClientId(e.target.value);
              void load(e.target.value);
            }}
            className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs"
          >
            <option value="">Which client?</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {err && <p className="text-red-600">{err}</p>}
          {clientId && items && items.length === 0 && <p className="text-slate-500">No open close tasks for {monthLabel}. Start the close on the Close Tracker first.</p>}
          {items && items.length > 0 && (
            <select value={itemId} onChange={(e) => setItemId(e.target.value)} className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs">
              <option value="">Which task? ({monthLabel} close)</option>
              {phases.map((ph) => (
                <optgroup key={ph} label={ph}>
                  {items
                    .filter((i) => i.phase === ph)
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.title}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          )}
          <label className="flex items-center gap-2 text-slate-600">
            <input type="checkbox" checked={alsoFile} onChange={(e) => setAlsoFile(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-700" />
            Also file the email to the client&apos;s Outlook folder
          </label>
          <button
            disabled={pending || !itemId}
            onClick={() => {
              attach(itemId, alsoFile);
              setOpen(false);
            }}
            className="rounded-md border border-emerald-700 px-3 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-40"
          >
            📎 Attach
          </button>
        </div>
      )}
    </div>
  );
}

/** The whole Inbox, brought in with a suggested folder for each email. */
function FilingPanel({
  rows,
  connection,
  clients,
  folders,
  folderError,
  loadFolders,
  pending,
  run,
}: {
  rows: FilingRow[];
  connection: Connection;
  clients: { id: string; name: string }[];
  folders: OutlookFolder[] | null;
  folderError: string | null;
  loadFolders: () => Promise<void>;
  pending: boolean;
  run: (fn: () => Promise<{ error?: string } | { message: string }>, onOk?: () => void) => void;
}) {
  const withSug = rows.filter((r) => r.folder && r.folder.path !== "Deleted Items");
  const notices = rows.filter((r) => r.folder?.path === "Deleted Items");
  const without = rows.filter((r) => !r.folder);
  const shown = [...withSug, ...notices];
  const [showNone, setShowNone] = useState(false);
  const scan = (mode: "new" | "backlog") =>
    run(async () => {
      const r = await scanFiling(mode);
      return r.error ? { error: r.error } : { message: r.message };
    });

  return (
    <details open={rows.length > 0} className="rounded-xl border border-slate-200 bg-white p-4">
      <summary className="flex cursor-pointer flex-wrap items-center gap-3 text-sm font-semibold text-slate-900">
        File your inbox
        <span className="rounded-full bg-slate-900 px-2 py-0.5 font-mono text-xs text-white">{rows.length}</span>
        <span className="text-xs font-normal text-slate-400">every email in your Inbox, with a suggested folder</span>
      </summary>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button disabled={pending} onClick={() => scan("new")} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
          {pending ? "Working…" : "Scan for new mail"}
        </button>
        <button disabled={pending || connection.backlogDone} onClick={() => scan("backlog")} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50" title="Brings in the next 100 older emails still in your Inbox">
          {connection.backlogDone ? "Whole Inbox brought in" : "Bring in older emails"}
        </button>
        {withSug.length > 0 && (
          <button
            disabled={pending}
            onClick={() => confirm("File " + Math.min(40, withSug.length) + " emails into their suggested folders now? They move out of your Inbox.") && run(() => fileAllSuggested("folders"))}
            className="rounded-lg border border-emerald-700 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
          >
            📁 File all {withSug.length} suggestions
          </button>
        )}
        {notices.length > 0 && (
          <button
            disabled={pending}
            onClick={() => confirm("Move " + Math.min(40, notices.length) + " Docket notice emails to Deleted Items? (They are re-sent every day; you can still restore them from Deleted Items.)") && run(() => fileAllSuggested("trash"))}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            🗑 Delete {notices.length} Docket notice{notices.length === 1 ? "" : "s"}
          </button>
        )}
        <label className="ml-auto flex items-center gap-2 text-xs text-slate-500" title="New mail from a sender you've already filed to the same folder twice is moved there for you, with no click.">
          <input type="checkbox" checked={connection.autoFile} onChange={(e) => run(() => setAutoFile(e.target.checked))} className="h-3.5 w-3.5 accent-emerald-700" />
          Auto-file senders I&apos;ve filed twice
        </label>
      </div>

      {rows.length === 0 && <p className="mt-3 text-xs text-slate-400">Nothing waiting. Press Scan for new mail, or Bring in older emails to work through what&apos;s already in your Inbox.</p>}

      <ul className="mt-3 divide-y divide-slate-100">
        {shown.slice(0, 60).map((r) => (
          <FilingRowItem key={r.id} r={r} clients={clients} folders={folders} folderError={folderError} loadFolders={loadFolders} pending={pending} run={run} />
        ))}
      </ul>
      {shown.length > 60 && <p className="mt-2 text-xs text-slate-400">Showing 60 of {shown.length}. File these and the next ones appear.</p>}

      {without.length > 0 && (
        <div className="mt-3">
          <button onClick={() => setShowNone((v) => !v)} className="text-xs font-medium text-slate-600 underline">
            {showNone ? "Hide" : "Show"} {without.length} email{without.length === 1 ? "" : "s"} with no suggestion
          </button>
          {showNone && (
            <ul className="mt-2 divide-y divide-slate-100">
              {without.slice(0, 60).map((r) => (
                <FilingRowItem key={r.id} r={r} clients={clients} folders={folders} folderError={folderError} loadFolders={loadFolders} pending={pending} run={run} />
              ))}
            </ul>
          )}
        </div>
      )}
    </details>
  );
}

function FilingRowItem({
  r,
  clients,
  folders,
  folderError,
  loadFolders,
  pending,
  run,
}: {
  r: FilingRow;
  clients: { id: string; name: string }[];
  folders: OutlookFolder[] | null;
  folderError: string | null;
  loadFolders: () => Promise<void>;
  pending: boolean;
  run: (fn: () => Promise<{ error?: string } | { message: string }>, onOk?: () => void) => void;
}) {
  return (
    <li className="space-y-1 py-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-sm text-slate-900">
          <span className="font-semibold">{r.fromName}</span>
          {r.toText ? <span className="text-slate-400"> → {r.toText}</span> : null}
          <span className="text-slate-400"> · </span>
          {r.webLink ? (
            <a href={r.webLink} target="_blank" rel="noopener noreferrer" className="hover:underline">
              {r.subject}
            </a>
          ) : (
            r.subject
          )}
        </p>
        <span className="flex shrink-0 items-center gap-3 text-xs text-slate-400">
          {fmt(r.receivedAt)}
          <button disabled={pending} onClick={() => run(async () => skipQueued(r.id))} className="hover:text-slate-700" title="Leave it in the Inbox and remove it from this list">
            Skip
          </button>
        </span>
      </div>
      <EmailBody id={{ queueId: r.id }} />
      <FileControl
        clients={clients}
        suggestedClient={r.folder && !r.folder.id ? r.clientId : null}
        suggestedFolder={r.folder && r.folder.id ? { id: r.folder.id, path: r.folder.path } : null}
        filed={null}
        folders={folders}
        folderError={folderError}
        loadFolders={loadFolders}
        pending={pending}
        file={(target) => run(() => fileEmail({ queueId: r.id, target }))}
      />
    </li>
  );
}
