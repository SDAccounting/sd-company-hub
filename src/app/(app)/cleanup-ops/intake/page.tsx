import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { loadFinanceContext } from "@/lib/cleanup-finance-data";
import { CleanupNav } from "../cleanup-nav";
import { IntakeList, type IntakeRow } from "./intake-list";

export const dynamic = "force-dynamic";

export default async function IntakePage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/cleanup-ops");

  const supabase = await createClient();
  const { staffFinance } = await loadFinanceContext(supabase);

  const [{ data: rows }, { data: clients }, { data: staff }] = await Promise.all([
    supabase
      .from("cleanup_intake_queue")
      .select(
        "id, status, proposal_name, client_name, ignition_proposal_ref, accepted_at, total_value, match_reason, matched_client_id, review_note",
      )
      .order("accepted_at", { ascending: false })
      .returns<IntakeRow[]>(),
    supabase
      .from("clients")
      .select("id, display_name")
      .neq("status", "archived")
      .order("display_name")
      .returns<{ id: string; display_name: string }[]>(),
    supabase
      .from("staff")
      .select("id, full_name")
      .eq("active", true)
      .order("full_name")
      .returns<{ id: string; full_name: string }[]>(),
  ]);

  const earners = new Set(staffFinance.filter((s) => s.earns_commission).map((s) => s.staff_id));
  const pending = (rows ?? []).filter((r) => r.status === "pending").length;

  return (
    <div>
      <CleanupNav active="/cleanup-ops/intake" isAdmin intakeCount={pending} />
      <h1 className="text-lg font-semibold text-slate-900">Ignition intake</h1>
      <p className="mt-1 max-w-3xl text-sm text-slate-500">
        Accepted proposals that look like cleanup work land here with everything Ignition knows pre-filled. You split
        each one into cleanup years and set the tax carve-out, because Ignition holds neither. Confirming creates the
        tracker rows and their checklists.
      </p>
      <IntakeList
        rows={rows ?? []}
        clients={(clients ?? []).map((c) => ({ id: c.id, name: c.display_name }))}
        staff={(staff ?? []).map((s) => ({ id: s.id, name: s.full_name, earns: earners.has(s.id) }))}
      />
    </div>
  );
}
