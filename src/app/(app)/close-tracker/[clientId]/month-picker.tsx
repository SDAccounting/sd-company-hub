"use client";

import { useRouter } from "next/navigation";

/** Switch between the months a client has closes for (e.g. finishing last month while starting this one). */
export function MonthPicker({ clientId, current, options }: { clientId: string; current: string; options: { value: string; label: string }[] }) {
  const router = useRouter();
  return (
    <select
      value={current}
      onChange={(e) => router.push(`/close-tracker/${clientId}?month=${e.target.value}`)}
      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-800"
      aria-label="Month"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
