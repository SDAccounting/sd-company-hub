import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface Row {
  id: string;
  display_name: string;
  in_close_tracker: boolean;
  sop_content: string | null;
  primary_staff_id: string | null;
}

export default async function MissingSopsPage() {
  const supabase = await createClient();
  const [{ data: clients }, { data: staff }, { data: accounts }] = await Promise.all([
    supabase
      .from("clients")
      .select("id, display_name, in_close_tracker, sop_content, primary_staff_id")
      .eq("status", "active")
      .is("sop_url", null)
      .order("display_name")
      .returns<Row[]>(),
    supabase.from("staff").select("id, full_name").returns<{ id: string; full_name: string }[]>(),
    supabase.from("client_financial_accounts").select("client_id").eq("active", true).returns<{ client_id: string }[]>(),
  ]);

  const names = new Map((staff ?? []).map((s) => [s.id, s.full_name]));
  const acctCount = new Map<string, number>();
  for (const a of accounts ?? []) acctCount.set(a.client_id, (acctCount.get(a.client_id) ?? 0) + 1);

  const rows = (clients ?? []).filter((c) => !/^test client/i.test(c.display_name));
  const onTracker = rows.filter((c) => c.in_close_tracker);
  const other = rows.filter((c) => !c.in_close_tracker);

  const table = (list: Row[]) => (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
      {list.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
          <Link href={`/clients/${c.id}`} className="w-72 font-medium text-slate-900 hover:underline">
            {c.display_name}
          </Link>
          <span className="w-40 text-slate-500">{c.primary_staff_id ? names.get(c.primary_staff_id) ?? "—" : "No one assigned"}</span>
          <span className="w-32 text-xs text-slate-400">{acctCount.get(c.id) ? `${acctCount.get(c.id)} accounts listed` : "No accounts listed"}</span>
          {c.sop_content && <span className="text-xs text-slate-400">Has notes</span>}
          <Link href={`/clients/${c.id}/edit`} className="ml-auto text-xs text-orange-600 hover:text-orange-700">
            Add SOP link
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <Link href="/clients" className="text-xs text-slate-500 hover:text-slate-700">
        ← Clients
      </Link>
      <h1 className="mt-1 text-lg font-semibold text-slate-900">Clients with no SOP</h1>
      <p className="mt-1 max-w-2xl text-sm text-slate-500">
        Active clients with no SOP linked. Some have a blank template sitting in the SharePoint SOP folder, which doesn&apos;t count until it&apos;s filled in. Once an SOP is
        written, paste its SharePoint link under <span className="font-medium">Edit client → SOP</span> and the client drops off this list.
      </p>

      <h2 className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-400">On the Close Tracker ({onTracker.length})</h2>
      <div className="mt-2">{table(onTracker)}</div>

      {other.length > 0 && (
        <>
          <h2 className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-400">Not on the Close Tracker ({other.length})</h2>
          <div className="mt-2">{table(other)}</div>
        </>
      )}
    </div>
  );
}
