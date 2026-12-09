"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

type Result = { error?: string };

const clean = (s: string) => s.trim().replace(/\s+/g, " ").slice(0, 60);
const refresh = () => revalidatePath("/close-tracker", "layout");

export async function addCategory(rawName: string): Promise<Result> {
  const name = clean(rawName);
  if (!name) return { error: "Give the category a name." };
  const supabase = await createClient();
  const { data: last } = await supabase.from("close_categories").select("sort_order").order("sort_order", { ascending: false }).limit(1);
  // New categories go just before Additional Items (the catch-all stays last).
  const { data: cats } = await supabase.from("close_categories").select("name, sort_order").order("sort_order");
  const catchAll = (cats ?? []).find((c) => c.name === "Additional Items");
  const order = catchAll ? catchAll.sort_order : (last?.[0]?.sort_order ?? 0) + 10;
  if (catchAll) await supabase.from("close_categories").update({ sort_order: catchAll.sort_order + 10 }).eq("name", "Additional Items");
  const { error } = await supabase.from("close_categories").insert({ name, sort_order: order, sort_start: 900, due_basis: "close" });
  if (error) return { error: error.code === "23505" ? "There's already a category with that name." : error.message };
  refresh();
  return {};
}

export async function renameCategory(oldName: string, rawName: string): Promise<Result> {
  const name = clean(rawName);
  if (!name) return { error: "Give the category a name." };
  if (name === oldName) return {};
  const supabase = await createClient();
  const { error } = await supabase.from("close_categories").update({ name }).eq("name", oldName);
  if (error) return { error: error.code === "23505" ? "There's already a category with that name." : error.message };
  // Tasks point at the category by name.
  await supabase.from("close_checklist_template_items").update({ phase: name }).eq("phase", oldName);
  await supabase.from("client_close_extra_tasks").update({ phase: name }).eq("phase", oldName);
  await supabase.from("close_checklist_items").update({ phase: name }).eq("phase", oldName);
  refresh();
  return {};
}

export async function moveCategory(name: string, direction: "up" | "down"): Promise<Result> {
  const supabase = await createClient();
  const { data: cats } = await supabase.from("close_categories").select("id, name, sort_order").order("sort_order");
  const list = cats ?? [];
  const i = list.findIndex((c) => c.name === name);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return {};
  const a = list[i];
  const b = list[j];
  await supabase.from("close_categories").update({ sort_order: b.sort_order }).eq("id", a.id);
  await supabase.from("close_categories").update({ sort_order: a.sort_order }).eq("id", b.id);
  refresh();
  return {};
}

export async function setCategoryBasis(name: string, basis: "statement" | "categorize" | "close"): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.from("close_categories").update({ due_basis: basis }).eq("name", name);
  if (error) return { error: error.message };
  refresh();
  return {};
}

export async function deleteCategory(name: string): Promise<Result> {
  const supabase = await createClient();
  const used = await Promise.all([
    supabase.from("close_checklist_template_items").select("id", { count: "exact", head: true }).eq("phase", name),
    supabase.from("client_close_extra_tasks").select("id", { count: "exact", head: true }).eq("phase", name),
  ]);
  const n = used.reduce((sum, r) => sum + (r.count ?? 0), 0);
  if (n > 0) return { error: `${n} task${n === 1 ? " is" : "s are"} still in "${name}". Move them to another category first.` };
  const { error } = await supabase.from("close_categories").delete().eq("name", name);
  if (error) return { error: error.message };
  refresh();
  return {};
}

export async function setCategorySoonDays(name: string, days: number): Promise<Result> {
  const n = Math.max(0, Math.min(90, Math.round(days)));
  const supabase = await createClient();
  const { error } = await supabase.from("close_categories").update({ soon_days: n }).eq("name", name);
  if (error) return { error: error.message.includes("soon_days") ? "Run migration 0044 in Supabase first." : error.message };
  refresh();
  return {};
}
