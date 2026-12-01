import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { REMIT_BY_KEY } from "@/lib/remit";

export const dynamic = "force-dynamic";

interface LogRow {
  id: number;
  ts: string;
  staff_name: string | null;
  action: string;
  client_name: string | null;
  month: string | null;
  field_type: string | null;
  detail: string | null;
}

export default async function RemittanceLogPage({ searchParams }: { searchParams: Promise<{ staff?: string; q?: string }> }) {
  const access = await getStaffAccess();
  if (!access.staff || (access.staff.role !== "admin" && access.staff.role !== "manager")) redirect("/tax-remittance");
  const { staff = "", q = "" } = await searchParams;

  const supabase = await createClient();
  let query = supabase
    .from("remit_audit_log")
    .select("id, ts, staff_name, action, client_name, month, field_type, detail")
    .order("ts", { ascending: false })
    .limit(500);
  if (staff) query = query.eq("staff_name", staff);
  if (q) query = query.ilike("client_name", `%${q}%`);
  const { data } = await query.returns<LogRow[]>();

  const { data: names } = await supabase.from("remit_audit_log").select("staff_name").limit(2000).returns<{ staff_name: string | null }[]>();
  const people = [...new Set((names ?? []).map((n) => n.staff_name).filter(Boolean) as string[])].sort();

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <Link href="/tax-remittance" className="text-sm text-slate-500 hover:text-slate-900">
            ← Back to the tracker
          </Link>
          <h1 className="mt-1 text-lg font-semibold text-slate-900">Remittance log</h1>
          <p className="text-sm text-slate-500">Every change made on the tracker, newest first (latest 500).</p>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
        <select name="staff" defaultValue={staff} className="rounded-md border border-slate-300 px-2 py-1.5">
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <input name="q" defaultValue={q} placeholder="Search client…" className="rounded-md border border-slate-300 px-2 py-1.5" />
        <button className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white">Filter</button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-2 font-medium">When</th>
              <th className="px-3 py-2 font-medium">Who</th>
              <th className="px-3 py-2 font-medium">Action</th>
              <th className="px-3 py-2 font-medium">Client</th>
              <th className="px-3 py-2 font-medium">Item</th>
              <th className="px-3 py-2 font-medium">Detail</th>
            </tr>
          </thead>
          <tbody>
            {(data ?? []).map((r) => (
              <tr key={r.id} className="border-b border-slate-100 last:border-0">
                <td className="whitespace-nowrap px-4 py-2 text-xs text-slate-500">{new Date(r.ts).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}</td>
                <td className="px-3 py-2">{r.staff_name ?? "—"}</td>
                <td className="px-3 py-2">{r.action}</td>
                <td className="px-3 py-2 font-medium text-slate-900">{r.client_name ?? "—"}</td>
                <td className="px-3 py-2 text-xs text-slate-500">
                  {r.field_type ? REMIT_BY_KEY.get(r.field_type)?.label ?? r.field_type : "—"}
                  {r.month && ` · ${r.month}`}
                </td>
                <td className="px-3 py-2 text-xs text-slate-500">{r.detail}</td>
              </tr>
            ))}
            {(data ?? []).length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  Nothing logged.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
