"use client";

import { useState, useTransition } from "react";
import { savePartner } from "./actions";

export function PartnerSelect({
  staffId,
  kind,
  value,
  options,
  canEdit,
}: {
  staffId: string;
  kind: "reviewer" | "approver";
  value: string;
  options: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const [current, setCurrent] = useState(value);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!canEdit) {
    return <span className="text-slate-900">{options.find((o) => o.id === value)?.name ?? <span className="text-slate-400">— none —</span>}</span>;
  }

  return (
    <span className="inline-flex items-center gap-2">
      <select
        value={current}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          const prev = current;
          setCurrent(next);
          setMsg(null);
          startTransition(async () => {
            const r = await savePartner(staffId, kind, next);
            if (r.error) {
              setCurrent(prev);
              setMsg(r.error);
            } else setMsg("Saved");
          });
        }}
        className="min-w-40 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
      >
        <option value="">— none —</option>
        {options
          .filter((o) => o.id !== staffId)
          .map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
      </select>
      {msg && <span className={`text-xs ${msg === "Saved" ? "text-emerald-600" : "text-red-600"}`}>{msg}</span>}
    </span>
  );
}
