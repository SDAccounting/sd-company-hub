"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signOffPeriod } from "./signoff-actions";

export interface SignoffInfo {
  start: string;
  end: string;
  totalHours: number;
  signedAt: string | null;
  signedHours: number | null;
  canSign: boolean;
}

const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const fmtHours = (n: number) => n.toFixed(2).replace(/\.?0+$/, "");

export function SignoffPanel({ info, readOnly, name }: { info: SignoffInfo; readOnly: boolean; name: string | null }) {
  const router = useRouter();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const signed = info.signedAt !== null;
  const period = `${fmtDate(info.start)} to ${fmtDate(info.end)}`;

  return (
    <div className={`rounded-xl border p-4 ${signed ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-white"}`}>
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Pay period sign-off</h2>
      <p className="mt-1 text-sm text-slate-700">
        {period} · <span className="font-semibold">{fmtHours(signed ? (info.signedHours ?? 0) : info.totalHours)} hours</span>
      </p>

      {signed ? (
        <p className="mt-2 text-sm text-emerald-800">
          ✓ {readOnly ? `${name ?? "They"} signed` : "You signed"} off on {fmtDate(info.signedAt!.slice(0, 10))}. These hours are locked. Ask an
          admin if something needs correcting.
        </p>
      ) : readOnly ? (
        <p className="mt-2 text-sm text-slate-500">{name ?? "They"} haven&apos;t signed off on this pay period yet.</p>
      ) : (
        <>
          <label className={`mt-3 flex items-start gap-2 text-sm ${info.canSign ? "text-slate-700" : "text-slate-400"}`}>
            <input
              type="checkbox"
              checked={checked}
              disabled={!info.canSign || pending}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-slate-900"
            />
            <span>
              I agree. These are the hours I&apos;ve worked over the last two weeks ({period}), {fmtHours(info.totalHours)} hours in total.
            </span>
          </label>
          {!info.canSign && (
            <p className="mt-1 text-xs text-slate-400">Sign-off opens on the Thursday of the last week of the pay period.</p>
          )}
          {info.canSign && (
            <button
              disabled={!checked || pending}
              onClick={() => {
                if (!confirm("Once you sign off, these hours are locked. Continue?")) return;
                setError(null);
                startTransition(async () => {
                  const result = await signOffPeriod(info.start);
                  if (result.error) setError(result.error);
                  else router.refresh();
                });
              }}
              className="mt-3 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40"
            >
              {pending ? "Signing…" : "Sign off and lock"}
            </button>
          )}
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
        </>
      )}
    </div>
  );
}
