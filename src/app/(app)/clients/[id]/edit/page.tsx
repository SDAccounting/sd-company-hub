import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Client } from "@/lib/types";
import { updateClient } from "./actions";
import { getStaffAccess } from "@/lib/access";
import { PAYROLL_FREQUENCIES } from "@/lib/remit";
import { DeleteClient, type DeleteSummary } from "./delete-client";

export const dynamic = "force-dynamic";

function TextField({
  name,
  label,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue: string | number | null;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-wide text-slate-400">{label}</span>
      <input
        name={name}
        defaultValue={defaultValue ?? ""}
        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
      />
    </label>
  );
}

export default async function EditClientPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: client } = await supabase
    .from("clients")
    .select("*")
    .eq("id", id)
    .maybeSingle<Client>();

  if (!client) {
    notFound();
  }

  const boundUpdate = updateClient.bind(null, client.id);

  const access = await getStaffAccess();
  const canSeeBilling = access.staff?.role === "admin" || access.staff?.role === "manager";
  const { data: billing } = canSeeBilling
    ? await supabase
        .from("client_billing")
        .select("billing_rate, billing_frequency")
        .eq("client_id", client.id)
        .maybeSingle<{ billing_rate: number | null; billing_frequency: string | null }>()
    : { data: null };
  const { data: staffList } = await supabase
    .from("staff")
    .select("id, full_name")
    .eq("active", true)
    .order("full_name")
    .returns<{ id: string; full_name: string }[]>();
  // What a delete would take with it (only worked out for admins, who are the only ones who see the button).
  const count = async (table: string, column = "client_id") =>
    access.staff?.role === "admin"
      ? ((await supabase.from(table).select("*", { count: "exact", head: true }).eq(column, client.id)).count ?? 0)
      : 0;
  const { data: hourRows } =
    access.staff?.role === "admin"
      ? await supabase.from("time_entries").select("hours").eq("client_id", client.id).returns<{ hours: number }[]>()
      : { data: [] as { hours: number }[] };
  const deleteSummary: DeleteSummary = {
    hours: (hourRows ?? []).reduce((t, r) => t + Number(r.hours), 0),
    hourEntries: hourRows?.length ?? 0,
    tasks: await count("tasks"),
    closes: await count("client_closes"),
    remitCells: await count("remit_cells"),
    taxAccounts: await count("client_tax_accounts"),
    accounts: await count("client_financial_accounts"),
    engagements: await count("cleanup_engagements"),
  };
  const selectCls = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none";

  return (
    <div>
      <Link href={`/clients/${client.id}`} className="text-sm text-slate-500 hover:text-slate-900">
        ← {client.display_name}
      </Link>
      <h1 className="mt-2 text-lg font-semibold text-slate-900">Edit client</h1>

      <form action={boundUpdate} className="mt-6 space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Basics</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField name="display_name" label="Display name" defaultValue={client.display_name} />
            <TextField name="legal_name" label="Legal name" defaultValue={client.legal_name} />
            <TextField name="entity_type" label="Entity type" defaultValue={client.entity_type} />
            <label className="block">
              <span className="text-xs uppercase tracking-wide text-slate-400">Status</span>
              <select
                name="status"
                defaultValue={client.status}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
              >
                <option value="lead">Lead</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Contact info</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField name="contact_name" label="Contact" defaultValue={client.contact_name} />
            <TextField name="email" label="Email" defaultValue={client.email} />
            <TextField name="phone" label="Phone" defaultValue={client.phone} />
            <TextField name="address" label="Address" defaultValue={client.address} />
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Business numbers</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <TextField name="cra_business_number" label="CRA business #" defaultValue={client.cra_business_number} />
            <TextField name="hst_number" label="HST #" defaultValue={client.hst_number} />
            <TextField name="payroll_account_number" label="Payroll (RP) #" defaultValue={client.payroll_account_number} />
            <TextField name="wsib_number" label="WSIB #" defaultValue={client.wsib_number} />
            <TextField name="eht_number" label="EHT #" defaultValue={client.eht_number} />
            <TextField name="year_end" label="Year end (MM-DD)" defaultValue={client.year_end} />
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Engagement</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <TextField name="accounting_software" label="Accounting software" defaultValue={client.accounting_software} />
            {canSeeBilling && (
              <>
                <TextField name="billing_rate" label="Billing rate (admins only)" defaultValue={billing?.billing_rate ?? null} />
                <TextField name="billing_frequency" label="Billing frequency (admins only)" defaultValue={billing?.billing_frequency ?? null} />
              </>
            )}
            <TextField name="reporting_frequency" label="Reporting frequency" defaultValue={client.reporting_frequency} />
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Our team and service</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="text-xs uppercase tracking-wide text-slate-400">Preparer</span>
              <select name="preparer_staff_id" defaultValue={client.preparer_staff_id ?? ""} className={selectCls}>
                <option value="">{client.preparer_name && !client.preparer_staff_id ? `${client.preparer_name} (no login yet)` : "—"}</option>
                {client.preparer_staff_id && !staffList?.some((s) => s.id === client.preparer_staff_id) && (
                  <option value={client.preparer_staff_id}>Assigned (hidden)</option>
                )}
                {staffList?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs uppercase tracking-wide text-slate-400">Reviewer</span>
              <select name="reviewer_staff_id" defaultValue={client.reviewer_staff_id ?? ""} className={selectCls}>
                <option value="">{client.reviewer_name && !client.reviewer_staff_id ? `${client.reviewer_name} (no login yet)` : "—"}</option>
                {client.reviewer_staff_id && !staffList?.some((s) => s.id === client.reviewer_staff_id) && (
                  <option value={client.reviewer_staff_id}>Assigned (hidden)</option>
                )}
                {staffList?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs uppercase tracking-wide text-slate-400">Service</span>
              <select name="service_level" defaultValue={client.service_level} className={selectCls}>
                <option value="monthly">Monthly close</option>
                <option value="year_end_only">Year-end only</option>
              </select>
            </label>
            <label className="mt-6 flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                name="in_close_tracker"
                defaultChecked={client.in_close_tracker}
                className="h-4 w-4 rounded border-slate-300 accent-slate-900"
              />
              Show in Close Tracker
            </label>
            <label className="mt-6 flex items-center gap-2 text-sm text-slate-700" title="Turn on once this client's tracker tasks are fully imported. Month-end then ticks itself and the dashboard box is locked.">
              <input type="checkbox" name="auto_month_end" defaultChecked={client.auto_month_end ?? false} className="h-4 w-4 rounded border-slate-300 accent-slate-900" />
              Month-end ticks automatically (tracker fully imported)
            </label>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Client&apos;s own accountant</h2>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField name="accountant_firm" label="Firm" defaultValue={client.accountant_firm} />
            <TextField name="accountant_name" label="Name" defaultValue={client.accountant_name} />
            <TextField name="accountant_phone" label="Phone" defaultValue={client.accountant_phone} />
            <TextField name="accountant_email" label="Email" defaultValue={client.accountant_email} />
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Payroll</h2>
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="runs_payroll"
              defaultChecked={client.runs_payroll}
              className="h-4 w-4 rounded border-slate-300 accent-slate-900"
            />
            This client runs payroll
          </label>
          <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs uppercase tracking-wide text-slate-400">Payroll frequency</span>
              <select name="payroll_frequency" defaultValue={client.payroll_frequency ?? ""} className={selectCls}>
                <option value="">Not set</option>
                {PAYROLL_FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
                {client.payroll_frequency && !PAYROLL_FREQUENCIES.some((f) => f.value === client.payroll_frequency) && (
                  <option value={client.payroll_frequency}>{client.payroll_frequency} (existing)</option>
                )}
              </select>
            </label>
            <TextField name="payroll_platform" label="Payroll platform" defaultValue={client.payroll_platform} />
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">SOP</h2>
          <div className="mt-3">
            <TextField name="sop_url" label="Linked SOP document (optional)" defaultValue={client.sop_url} />
          </div>
          <div className="mt-4">
            <TextField name="claude_folder_url" label="Claude folder in SharePoint (optional: open the folder and paste the address-bar link)" defaultValue={client.claude_folder_url ?? null} />
          </div>
          <label className="mt-4 block">
            <span className="text-xs uppercase tracking-wide text-slate-400">
              SOP notes (shown on the client page)
            </span>
            <textarea
              name="sop_content"
              defaultValue={client.sop_content ?? ""}
              rows={8}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
            />
          </label>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">Notes</h2>
          <textarea
            name="notes"
            defaultValue={client.notes ?? ""}
            rows={4}
            className="mt-3 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
          />
        </section>

        <div className="flex gap-3">
          <button
            type="submit"
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Save
          </button>
          <Link
            href={`/clients/${client.id}`}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </Link>
        </div>
      </form>

      {access.staff?.role === "admin" && <DeleteClient clientId={client.id} name={client.display_name} summary={deleteSummary} />}
    </div>
  );
}
