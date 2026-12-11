import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { MONTHS, REMIT_BY_TAX, closeMonthFor, monthEndApplies, type Month } from "@/lib/remit";
import { CELL_COLUMNS, rowToCell, type CellRow } from "@/lib/remit-db";
import { TYPE_BY_KEY, TYPE_ORDER, isComplete, yeStateMonth, type CellData, type TypeSetup } from "@/lib/remit-logic";
import { Tracker, type BoardRow, type OverdueItem } from "./tracker";

export const dynamic = "force-dynamic";

interface ClientRow {
  id: string;
  display_name: string;
  in_close_tracker: boolean | null;
  remit_owner_staff_id: string | null;
  remit_notes: string | null;
  month_end_freq: "none" | "monthly" | "quarterly" | "annual";
  month_end_anchor: number;
  month_end_annual_month: string | null;
}

interface TaxRow {
  client_id: string;
  tax_type: string;
  filing_months: string[] | null;
  we_pay: boolean;
  we_file: boolean;
}

export default async function TaxRemittancePage({ searchParams }: { searchParams: Promise<{ m?: string; tab?: string }> }) {
  const access = await getStaffAccess();
  if (!access.staff) return null;
  const isAdmin = access.staff.role === "admin";

  const year = new Date().getFullYear();
  const currentMonthIdx = new Date().getMonth();
  const { m, tab } = await searchParams;
  const month: Month = (MONTHS as readonly string[]).includes(m ?? "") ? (m as Month) : MONTHS[currentMonthIdx];
  const view = tab === "outstanding" ? "outstanding" : "month";

  // Working in a month's tab means closing the previous month's books (Dec's close is worked in January).
  const closeMonth = closeMonthFor(month);
  const closeYear = month === "Jan" ? year - 1 : year;

  const supabase = await createClient();
  const [{ data: clients }, { data: taxRows }, { data: cellRows }, { data: staff }, { data: closeRows }] = await Promise.all([
    supabase
      .from("clients")
      .select("id, display_name, in_close_tracker, remit_owner_staff_id, remit_notes, month_end_freq, month_end_anchor, month_end_annual_month")
      .eq("status", "active")
      .order("display_name")
      .returns<ClientRow[]>(),
    supabase
      .from("client_tax_accounts")
      .select("client_id, tax_type, filing_months, we_pay, we_file")
      .returns<TaxRow[]>(),
    supabase.from("remit_cells").select(CELL_COLUMNS).eq("year", year).returns<CellRow[]>(),
    supabase.from("staff").select("id, full_name").eq("active", true).order("full_name").returns<{ id: string; full_name: string }[]>(),
    supabase
      .from("remit_cells")
      .select("client_id, field_type, filed_date, filed_staff_id")
      .in("field_type", ["monthend", "financials_sent"])
      .eq("year", closeYear)
      .eq("month", closeMonth)
      .returns<{ client_id: string; field_type: string; filed_date: string | null; filed_staff_id: string | null }[]>(),
  ]);
  const closes = new Map((closeRows ?? []).filter((r) => r.filed_date && r.field_type === "monthend").map((r) => [r.client_id, r]));
  const sentRows = new Map((closeRows ?? []).filter((r) => r.filed_date && r.field_type === "financials_sent").map((r) => [r.client_id, r]));

  // client -> key -> setup
  const setups = new Map<string, Map<string, TypeSetup>>();
  for (const t of taxRows ?? []) {
    const type = REMIT_BY_TAX.get(t.tax_type);
    if (!type || !t.filing_months || t.filing_months.length === 0) continue;
    const perClient = setups.get(t.client_id) ?? new Map<string, TypeSetup>();
    perClient.set(type.key, { months: t.filing_months, wePay: t.we_pay, weFile: t.we_file });
    setups.set(t.client_id, perClient);
  }

  const cells = new Map<string, CellData>();
  const cellKey = (clientId: string, mo: string, field: string) => `${clientId}|${mo}|${field}`;
  for (const r of cellRows ?? []) cells.set(cellKey(r.client_id, r.month, r.field_type), rowToCell(r));
  const cellOf = (clientId: string, mo: string, field: string) => cells.get(cellKey(clientId, mo, field)) ?? rowToCell(null);

  const rows: BoardRow[] = [];
  const overdue: OverdueItem[] = [];

  for (const c of clients ?? []) {
    const mine = setups.get(c.id) ?? new Map<string, TypeSetup>();
    const meApplies = monthEndApplies(
      { freq: c.month_end_freq, anchor: c.month_end_anchor, annualMonth: c.month_end_annual_month ?? "" },
      closeMonth,
    );
    if (mine.size === 0 && !meApplies) continue;

    const types: BoardRow["types"] = {};
    for (const [key, setup] of mine) {
      const type = TYPE_BY_KEY.get(key);
      if (!type || key === "monthend") continue;

      let stateMonth: string | null = null;
      if (type.kind === "january") {
        if (month === "Jan") stateMonth = "Jan";
      } else if (key === "ye") {
        const yeMonth = setup.months[0];
        const ye = cellOf(c.id, yeMonth, "ye");
        const started = !!(ye.filed || ye.notified || ye.approvedBy || ye.autoCleared);
        stateMonth = yeStateMonth(yeMonth, month, started);
        // Year-end drops off the board once it is complete.
        if (stateMonth && isComplete(type, setup, cellOf(c.id, stateMonth, "ye"))) stateMonth = null;
      } else if (setup.months.includes(month)) {
        stateMonth = month;
      }
      if (stateMonth) types[key] = { stateMonth, cell: cellOf(c.id, stateMonth, key), setup };

      // Earlier months this year that are still not complete.
      const scheduled = type.kind === "january" ? ["Jan"] : setup.months;
      for (const mo of scheduled) {
        const idx = MONTHS.indexOf(mo as Month);
        if (idx < 0 || idx >= currentMonthIdx) continue;
        const cell = cellOf(c.id, mo, key);
        if (isComplete(type, setup, cell)) continue;
        overdue.push({
          clientId: c.id,
          clientName: c.display_name,
          ownerId: c.remit_owner_staff_id,
          field: key,
          month: mo,
          monthsLate: currentMonthIdx - idx,
          cell,
          setup,
        });
      }
    }

    // Months-of-the-year list for this client doesn't matter when it has nothing this month.
    rows.push({
      clientId: c.id,
      name: c.display_name,
      ownerId: c.remit_owner_staff_id,
      notes: c.remit_notes ?? "",
      types,
      autoMonthEnd: !!c.in_close_tracker,
      monthEnd: { applies: meApplies, date: closes.get(c.id)?.filed_date ?? null, by: closes.get(c.id)?.filed_staff_id ?? null },
      financialsSent: { date: sentRows.get(c.id)?.filed_date ?? null, by: sentRows.get(c.id)?.filed_staff_id ?? null },
    });
  }

  overdue.sort((a, b) => a.month === b.month ? a.clientName.localeCompare(b.clientName) : MONTHS.indexOf(a.month as Month) - MONTHS.indexOf(b.month as Month));

  const monthRows = rows.filter((r) => Object.keys(r.types).length > 0 || r.monthEnd.applies);
  const columns = TYPE_ORDER.filter((k) => monthRows.some((r) => r.types[k]));

  const tabClass = (active: boolean) =>
    `border-b-2 px-3 py-2 text-sm font-medium transition ${active ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-700"}`;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Tax remittance tracker</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Each month&apos;s HST, WSIB, source deductions and the rest, with who has reviewed, filed, paid, notified and approved.
          Schedules are set on each client&apos;s Tax &amp; Payroll tab.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-slate-200">
        {MONTHS.map((mo) => (
          <Link key={mo} href={`/tax-remittance?m=${mo}`} className={tabClass(view === "month" && mo === month)}>
            {mo}
          </Link>
        ))}
        <Link href="/tax-remittance?tab=outstanding" className={tabClass(view === "outstanding")}>
          Outstanding
          {overdue.length > 0 && <span className="ml-1.5 rounded-full bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-700">{overdue.length}</span>}
        </Link>
        {(isAdmin || access.staff.role === "manager") && (
          <Link href="/tax-remittance/log" className={tabClass(false)}>
            Log
          </Link>
        )}
        <Link href="/tax-remittance/partners" className={tabClass(false)}>
          Partners
        </Link>
        <Link href="/tax-remittance/settings" className={tabClass(false)}>
          ⚙ Settings
        </Link>
      </div>

      <Tracker
        view={view}
        month={month}
        closeMonth={closeMonth}
        closeYear={closeYear}
        columns={columns}
        rows={monthRows}
        overdue={overdue}
        staff={(staff ?? []).map((s) => ({ id: s.id, name: s.full_name }))}
        meId={access.staff.id}
        isAdmin={isAdmin}
      />
    </div>
  );
}
