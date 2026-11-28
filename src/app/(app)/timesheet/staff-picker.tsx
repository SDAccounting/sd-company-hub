"use client";

import { useRouter } from "next/navigation";

export function StaffPicker({
  options,
  selectedId,
  monday,
}: {
  options: { id: string; name: string; active: boolean }[];
  selectedId: string;
  monday: string;
}) {
  const router = useRouter();

  return (
    <select
      value={selectedId}
      onChange={(e) => {
        const id = e.target.value;
        router.push(`/timesheet?week=${monday}${id ? `&staff=${id}` : ""}`);
      }}
      aria-label="Whose timesheet to view"
      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-700"
    >
      <option value="">My timesheet</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
          {o.active ? "" : " (inactive)"}
        </option>
      ))}
    </select>
  );
}
