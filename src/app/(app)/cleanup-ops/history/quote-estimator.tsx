"use client";

import { useState } from "react";

export interface QuoteBenchmarks {
  /** Hours per account across completed years: 25th percentile, median, 75th. */
  hpaLow: number;
  hpaMid: number;
  hpaHigh: number;
  /** Blended labour cost per hour across completed years. */
  costRate: number;
  target: number;
  floor: number;
  sampleYears: number;
}

const money = (n: number) => `$${Math.round(n).toLocaleString("en-CA")}`;

export function QuoteEstimator({ b }: { b: QuoteBenchmarks }) {
  const [accounts, setAccounts] = useState(6);
  const n = Math.max(0, accounts || 0);

  const feeFor = (hours: number, margin: number) => (margin < 1 ? (hours * b.costRate) / (1 - margin) : 0);
  const rows = [
    { label: "Lighter than usual", hours: n * b.hpaLow },
    { label: "Typical", hours: n * b.hpaMid },
    { label: "Heavier than usual", hours: n * b.hpaHigh },
  ];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Price a new year from history</h2>
          <p className="mt-0.5 max-w-xl text-xs text-slate-400">
            Based on {b.sampleYears} completed years: how many hours a year took per bank, card or other account, costed
            at ${b.costRate.toFixed(2)} an hour of labour. It&apos;s a starting point for the Ignition proposal, not a
            quote.
          </p>
        </div>
        <label className="text-xs text-slate-500">
          Accounts to clean up
          <input
            type="number"
            min={0}
            value={accounts}
            onChange={(e) => setAccounts(Number(e.target.value))}
            className="ml-2 w-20 rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </label>
      </div>

      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
            <th className="py-2 pr-3 font-medium">If it goes…</th>
            <th className="px-3 py-2 text-right font-medium">Hours</th>
            <th className="px-3 py-2 text-right font-medium">Fee at floor ({Math.round(b.floor * 100)}%)</th>
            <th className="px-3 py-2 text-right font-medium">Fee at target ({Math.round(b.target * 100)}%)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.label}>
              <td className="py-2 pr-3 text-slate-700">{r.label}</td>
              <td className="px-3 py-2 text-right font-mono">{r.hours.toFixed(1)}</td>
              <td className="px-3 py-2 text-right font-mono">{money(feeFor(r.hours, b.floor))}</td>
              <td className="px-3 py-2 text-right font-mono font-semibold">{money(feeFor(r.hours, b.target))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
