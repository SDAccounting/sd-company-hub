import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { loadFinanceContext } from "@/lib/cleanup-finance-data";
import { settingsFrom } from "@/lib/cleanup-pricing";
import { CleanupNav } from "../cleanup-nav";
import { FinanceSettingsForm } from "../../settings/cleanup-finance/finance-settings-form";
import { CostRates, type StaffRateRow } from "../../settings/cleanup-finance/cost-rates";
import { TemplateEditor, type TemplateItemRow } from "../../settings/cleanup-template/template-editor";
import { MarginSettingsForm } from "../pricing/margin-settings-form";

export const dynamic = "force-dynamic";

function Section({ title, blurb, children }: { title: string; blurb: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <p className="mt-1 max-w-3xl text-xs text-slate-500">{blurb}</p>
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

export default async function CleanupSettingsPage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/cleanup-ops");

  const supabase = await createClient();
  const { ctx, staffFinance } = await loadFinanceContext(supabase);

  const [{ data: staff }, { data: rateRows }, { data: settingsRows }, { data: template }] = await Promise.all([
    supabase.from("staff").select("id, full_name").eq("active", true).order("full_name").returns<{ id: string; full_name: string }[]>(),
    supabase
      .from("cleanup_staff_cost_rates")
      .select("staff_id, hourly_cost, effective_from")
      .returns<{ staff_id: string; hourly_cost: number; effective_from: string }[]>(),
    supabase.from("cleanup_settings").select("key, value").returns<{ key: string; value: unknown }[]>(),
    supabase
      .from("cleanup_checklist_templates")
      .select("id, name")
      .eq("is_default", true)
      .eq("active", true)
      .maybeSingle<{ id: string; name: string }>(),
  ]);

  const { data: items } = template
    ? await supabase
        .from("cleanup_checklist_template_items")
        .select("id, phase, title, sort_order, admin_only")
        .eq("template_id", template.id)
        .order("sort_order")
        .returns<TemplateItemRow[]>()
    : { data: [] as TemplateItemRow[] };

  const finance = new Map(staffFinance.map((s) => [s.staff_id, s]));
  const rateRowsByStaff: StaffRateRow[] = (staff ?? []).map((s) => {
    const mine = (rateRows ?? [])
      .filter((r) => r.staff_id === s.id)
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from))
      .map((r) => ({ rate: Number(r.hourly_cost), from: r.effective_from }));
    return { id: s.id, name: s.full_name, current: mine[0] ?? null, history: mine.slice(1) };
  });

  const phaseNumber = (p: string) => Number(/^\s*(\d+)/.exec(p)?.[1] ?? Number.MAX_SAFE_INTEGER);
  const phases = [...new Set((items ?? []).map((i) => i.phase))].sort((a, b) => phaseNumber(a) - phaseNumber(b));
  const margin = settingsFrom(settingsRows);

  return (
    <div className="space-y-5">
      <div>
        <CleanupNav active="/cleanup-ops/settings" isAdmin />
        <h1 className="text-lg font-semibold text-slate-900">Cleanup settings</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          The rules and rates behind Cleanup Ops: who earns commission and at what rate, what each person costs per hour,
          the margin you&apos;re aiming for, and the default checklist every new cleanup year starts with. Adding or
          removing people is done under{" "}
          <Link href="/settings/staff" className="underline hover:text-slate-900">
            Settings → Staff
          </Link>
          .
        </p>
      </div>

      <Section
        title="People and commission"
        blurb="Who earns commission on cleanup years, and the default rate. A rate set on an engagement wins over a person's rate, which wins over the default."
      >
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
          bare
        />
      </Section>

      <CostRates rows={rateRowsByStaff} bare />

      <Section
        title="Margin targets"
        blurb="What Pricing judges each cleanup year against. Below the floor reads as underpriced; between the floor and the target reads as thin. Overhead loads every wage rate to approximate burdened cost, and the fallback rate is used for anyone with no hourly cost on file."
      >
        <MarginSettingsForm
          targetPct={Math.round(margin.target * 100)}
          floorPct={Math.round(margin.floor * 100)}
          overheadPct={Math.round(margin.uplift * 100)}
          fallbackCost={margin.defaultCost}
        />
      </Section>

      <Section
        title={`Default checklist${template ? `: ${template.name}` : ""}`}
        blurb="Applied to every new cleanup year. Editing it doesn't touch checklists already in flight."
      >
        <TemplateEditor phases={phases} items={items ?? []} bare />
      </Section>
    </div>
  );
}
