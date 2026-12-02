import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { PartnerSelect } from "./partner-select";

export const dynamic = "force-dynamic";

export default async function PartnersPage() {
  const access = await getStaffAccess();
  if (!access.staff) return null;
  const canEdit = access.staff.role === "admin";

  const supabase = await createClient();
  const [{ data: staff }, { data: partners }] = await Promise.all([
    supabase.from("staff").select("id, full_name").eq("active", true).order("full_name").returns<{ id: string; full_name: string }[]>(),
    supabase
      .from("remit_partners")
      .select("staff_id, reviewer_staff_id, final_approver_staff_id")
      .returns<{ staff_id: string; reviewer_staff_id: string | null; final_approver_staff_id: string | null }[]>(),
  ]);

  const people = (staff ?? []).filter((s) => !/test/i.test(s.full_name));
  const options = people.map((s) => ({ id: s.id, name: s.full_name }));
  const byStaff = new Map((partners ?? []).map((p) => [p.staff_id, p]));

  return (
    <div className="space-y-4">
      <div>
        <Link href="/tax-remittance" className="text-sm text-slate-500 hover:text-slate-900">
          ← Back to the tracker
        </Link>
        <h1 className="mt-1 text-lg font-semibold text-slate-900">Workflow partners{canEdit ? "" : " (view only)"}</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          {canEdit
            ? "When someone marks a remittance Reviewed, its owner (the preparer) is emailed that they're clear to file. When the owner finishes all the work, their Final approver is emailed to sign off. The email reads this chart live. Changes save as you pick."
            : "Who reviews and who gives final approval for each person's work. Only an admin can change it. Tell Brad if something looks wrong."}
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3 font-medium">Preparer</th>
              <th className="px-3 py-3 font-medium">Peer reviewer</th>
              <th className="px-3 py-3 font-medium">Final approver</th>
            </tr>
          </thead>
          <tbody>
            {people.map((s) => {
              const p = byStaff.get(s.id);
              return (
                <tr key={s.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 font-medium text-slate-900">{s.full_name}</td>
                  <td className="px-3 py-3">
                    <PartnerSelect staffId={s.id} kind="reviewer" value={p?.reviewer_staff_id ?? ""} options={options} canEdit={canEdit} />
                  </td>
                  <td className="px-3 py-3">
                    <PartnerSelect staffId={s.id} kind="approver" value={p?.final_approver_staff_id ?? ""} options={options} canEdit={canEdit} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
