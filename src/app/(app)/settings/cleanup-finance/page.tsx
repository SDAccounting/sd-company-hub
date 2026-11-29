import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { loadFinanceContext } from "@/lib/cleanup-finance-data";
import { SettingsNav } from "../settings-nav";
import { FinanceSettingsForm } from "./finance-settings-form";
import { CostRates, type StaffRateRow } from "./cost-rates";

export const dynamic = "force-dynamic";

export default async function CleanupFinanceSettingsPage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/");

  const supabase = await createClient();
  const { ctx, staffFinance } = await loadFinanceContext(supabase);
  const { data: staff } = await supabase
    .from("staff")
    .select("id, full_name")
    .eq("active", true)
    .order("full_name")
    .returns<{ id: string; full_name: string }[]>();

  const finance = new Map(staffFinance.map((s) => [s.staff_id, s]));

  const { data: rateRows } = await supabase
    .from("cleanup_staff_cost_rates")
    .select("staff_id, hourly_cost, effective_from")
    .returns<{ staff_id: string; hourly_cost: number; effective_from: string }[]>();
  const rateRowsByStaff: StaffRateRow[] = (staff ?? []).map((s) => {
    const mine = (rateRows ?? [])
      .filter((r) => r.staff_id === s.id)
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from))
      .map((r) => ({ rate: Number(r.hourly_cost), from: r.effective_from }));
    return { id: s.id, name: s.full_name, current: mine[0] ?? null, history: mine.slice(1) };
  });

  return (
    <div>
      <SettingsNav active="/settings/cleanup-finance" />
      <h1 className="text-lg font-semibold text-slate-900">Cleanup finance</h1>
      <p className="mt-1 text-sm text-slate-500">
        Who earns commission on cleanup years, and the default rate. A rate set on an engagement wins over a
        person&apos;s rate, which wins over the default.
      </p>
      <FinanceSettingsForm
        defaultRatePct={Math.round(ctx.defaultRate * 10000) / 100}
        staff={(staff ?? []).map((s) => ({
          id: s.id,
          name: s.full_name,
          earns: finance.get(s.id)?.earns_commission ?? false,
          ratePct:
            finance.get(s.id)?.commission_rate === null || finance.get(s.id)?.commission_rate === undefined
              ? ""
              : String(Math.round(Number(finance.get(s.id)!.commission_rate) * 10000) / 100),
        }))}
      />
      <CostRates rows={rateRowsByStaff} />
    </div>
  );
}
