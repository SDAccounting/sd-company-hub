import type { createClient } from "@/lib/supabase/server";
import type { FinanceContext } from "./cleanup-finance";

type Db = Awaited<ReturnType<typeof createClient>>;

export interface StaffFinance {
  staff_id: string;
  earns_commission: boolean;
  commission_rate: number | null;
}

/** Default commission rate plus each commission earner's personal rate. */
export async function loadFinanceContext(db: Db): Promise<{ ctx: FinanceContext; staffFinance: StaffFinance[] }> {
  const { data: settings } = await db
    .from("cleanup_settings")
    .select("key, value")
    .returns<{ key: string; value: unknown }[]>();
  const defaultRate = Number(settings?.find((s) => s.key === "default_commission_rate")?.value ?? 0.05);

  const { data: staffFinance } = await db
    .from("cleanup_staff_finance")
    .select("staff_id, earns_commission, commission_rate")
    .returns<StaffFinance[]>();

  return {
    ctx: {
      defaultRate,
      staffRates: new Map((staffFinance ?? []).map((s) => [s.staff_id, s.commission_rate === null ? null : Number(s.commission_rate)])),
    },
    staffFinance: staffFinance ?? [],
  };
}
