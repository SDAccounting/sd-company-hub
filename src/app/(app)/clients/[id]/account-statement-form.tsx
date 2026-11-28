"use client";

import { useState, useTransition } from "react";
import { updateAccountStatement } from "./accounts-actions";
import { ordinal } from "@/lib/close-schedule";
import type { ClientFinancialAccount } from "@/lib/types";

const SOURCE_LABEL: Record<ClientFinancialAccount["statement_source"], string> = {
  bank_feed: "Imported by QBO",
  we_fetch: "We fetch from client bank account",
  client_sends: "Client sends it (auto-emailed)",
  platform: "Platform report (Wise, Stripe, Shopify, Wix…)",
  other: "Other",
};

const cls = "rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900";

function DayField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const n = Number(value);
  return (
    <span className="flex items-center gap-1.5">
      <label className="text-xs text-slate-500">{label}</label>
      <input
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 2))}
        placeholder={placeholder}
        className={`${cls} w-14 text-center`}
      />
      {n >= 1 && n <= 31 && <span className="text-xs text-slate-500">{ordinal(n)}</span>}
    </span>
  );
}

export function AccountStatementForm({
  clientId,
  account,
  staff,
}: {
  clientId: string;
  account: ClientFinancialAccount;
  staff: { id: string; full_name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState(account.statement_source);
  const [stmt, setStmt] = useState(account.statement_day?.toString() ?? "");
  const [cat, setCat] = useState(account.categorize_day?.toString() ?? "");
  const [close, setClose] = useState(account.close_day?.toString() ?? "");
  const [by, setBy] = useState(account.provided_by_staff_id ?? "");
  const [howTo, setHowTo] = useState(account.how_to ?? "");
  const [skill, setSkill] = useState(account.claude_skill ?? "");
  const [url, setUrl] = useState(account.source_url ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const num = (v: string) => (v ? Number(v) : null);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-slate-500 underline hover:text-slate-900">
        Statement details
      </button>
    );
  }

  return (
    <div className="mt-2 w-full space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={source} onChange={(e) => setSource(e.target.value as typeof source)} className={cls}>
          {Object.entries(SOURCE_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <DayField label="Statement day" value={stmt} onChange={setStmt} />
        <DayField label="Categorize by" value={cat} onChange={setCat} placeholder="client's" />
        <DayField label="Close by" value={close} onChange={setClose} placeholder="client's" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-slate-500">Provided by</label>
        <select value={by} onChange={(e) => setBy(e.target.value)} className={cls}>
          <option value="">Nobody in particular</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.full_name}
            </option>
          ))}
        </select>
        <label className="text-xs text-slate-500">Claude skill</label>
        <input value={skill} onChange={(e) => setSkill(e.target.value)} placeholder="skill name, if needed" className={`${cls} w-56`} />
      </div>
      {source === "we_fetch" && (
        <div className="flex items-center gap-2">
          <button type="button" disabled className="cursor-not-allowed rounded-md border border-dashed border-slate-300 px-3 py-1.5 text-xs text-slate-400">
            Open password manager (coming soon)
          </button>
          <span className="text-xs text-slate-400">The client&apos;s bank login will live in a password manager, never in the Hub.</span>
        </div>
      )}
      <textarea value={howTo} onChange={(e) => setHowTo(e.target.value)} rows={2} placeholder="How we get this statement (instructions)" className={`${cls} w-full`} />
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Link (optional)" className={`${cls} w-full`} />
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              const r = await updateAccountStatement(clientId, account.id, {
                statement_source: source,
                statement_day: num(stmt),
                categorize_day: num(cat),
                close_day: num(close),
                provided_by_staff_id: by || null,
                how_to: howTo,
                claude_skill: skill || null,
                source_url: url,
              });
              if (r.error) setError(r.error);
              else setOpen(false);
            })
          }
          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700">
          Cancel
        </button>
      </div>
    </div>
  );
}
