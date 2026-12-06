import type { SupabaseClient } from "@supabase/supabase-js";
import { defaultDueBasis, type DueBasis } from "@/lib/close-schedule";

// Month-end close categories (phases). They live in the close_categories table so they can be
// added, renamed and reordered; this list is the fallback if the table isn't there yet.

export interface CloseCategory {
  name: string;
  sort_order: number;
  sort_start: number;
  due_basis: "statement" | "categorize" | "close" | null;
}

export const FALLBACK_CATEGORIES: CloseCategory[] = [
  { name: "Intake", sort_order: 10, sort_start: 30, due_basis: "statement" },
  { name: "Pre-Close", sort_order: 20, sort_start: 110, due_basis: "categorize" },
  { name: "Transaction Review", sort_order: 30, sort_start: 210, due_basis: "categorize" },
  { name: "Account Reconciliation", sort_order: 40, sort_start: 490, due_basis: "close" },
  { name: "Payroll", sort_order: 50, sort_start: 900, due_basis: "close" },
  { name: "Tax & Filings", sort_order: 60, sort_start: 900, due_basis: "close" },
  { name: "Final Review", sort_order: 70, sort_start: 650, due_basis: "close" },
  { name: "Wrap-up", sort_order: 80, sort_start: 710, due_basis: "close" },
  { name: "Additional Items", sort_order: 90, sort_start: 900, due_basis: "close" },
];

export async function loadCategories(supabase: SupabaseClient): Promise<CloseCategory[]> {
  const { data, error } = await supabase.from("close_categories").select("name, sort_order, sort_start, due_basis").order("sort_order");
  if (error || !data || data.length === 0) return FALLBACK_CATEGORIES;
  return data as CloseCategory[];
}

/** Phases in category order; any phase that isn't a category (older data) goes last, in the order given. */
export function orderPhases(phases: string[], cats: CloseCategory[]): string[] {
  const rank = new Map(cats.map((c, i) => [c.name, i]));
  return [...new Set(phases)].sort((a, b) => (rank.get(a) ?? 999) - (rank.get(b) ?? 999));
}

/** The date a task in this category hangs off when none is chosen. */
export function basisForPhase(phase: string, cats: CloseCategory[]): Exclude<DueBasis, "fixed_day"> {
  return cats.find((c) => c.name === phase)?.due_basis ?? (defaultDueBasis(phase) as Exclude<DueBasis, "fixed_day">);
}
