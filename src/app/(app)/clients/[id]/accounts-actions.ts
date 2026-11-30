"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { AccountKind, TaxType } from "@/lib/types";

function check(error: { message: string } | null, what: string) {
  if (error) throw new Error(`Couldn't ${what}: ${error.message}`);
}

export async function addTaxAccount(clientId: string, formData: FormData) {
  const supabase = await createClient();

  const monthsRaw = String(formData.get("filing_months") ?? "").trim();
  const filing_months = monthsRaw
    ? monthsRaw.split(",").map((m) => m.trim()).filter(Boolean)
    : null;

  const { error } = await supabase.from("client_tax_accounts").insert({
    client_id: clientId,
    tax_type: String(formData.get("tax_type")) as TaxType,
    account_number: String(formData.get("account_number") ?? "").trim() || null,
    frequency: String(formData.get("frequency") ?? "").trim() || null,
    filing_months,
    we_pay: formData.get("we_pay") === "on",
  });
  check(error, "add the tax account");

  revalidatePath(`/clients/${clientId}`);
}

export async function deleteTaxAccount(clientId: string, taxAccountId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("client_tax_accounts").delete().eq("id", taxAccountId);
  check(error, "remove the tax account");
  revalidatePath(`/clients/${clientId}`);
}

export async function addFinancialAccount(clientId: string, formData: FormData) {
  const supabase = await createClient();

  const { error } = await supabase.from("client_financial_accounts").insert({
    client_id: clientId,
    kind: String(formData.get("kind")) as AccountKind,
    name: String(formData.get("name") ?? "").trim(),
    institution: String(formData.get("institution") ?? "").trim() || null,
    last4: String(formData.get("last4") ?? "").trim() || null,
  });
  check(error, "add the account");

  revalidatePath(`/clients/${clientId}`);
}

export async function deleteFinancialAccount(clientId: string, accountId: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("client_financial_accounts").delete().eq("id", accountId);
  check(error, "remove the account");
  revalidatePath(`/clients/${clientId}`);
}

export async function updateAccountStatement(
  clientId: string,
  accountId: string,
  input: {
    statement_source: "bank_feed" | "we_fetch" | "client_sends" | "platform" | "other";
    statement_day: number | null;
    categorize_day: number | null;
    close_day: number | null;
    provided_by_staff_id: string | null;
    how_to: string | null;
    claude_skill: string | null;
    source_url: string | null;
  },
): Promise<{ error?: string }> {
  const supabase = await createClient();
  const day = (n: number | null) => (n && n >= 1 && n <= 31 ? Math.round(n) : null);
  const { data, error } = await supabase
    .from("client_financial_accounts")
    .update({
      statement_source: input.statement_source,
      statement_day: day(input.statement_day),
      categorize_day: day(input.categorize_day),
      close_day: day(input.close_day),
      provided_by_staff_id: input.provided_by_staff_id || null,
      how_to: input.how_to?.trim() || null,
      claude_skill: input.claude_skill || null,
      source_url: input.source_url?.trim() || null,
    })
    .eq("id", accountId)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "You don't have permission to change this account." };
  revalidatePath(`/clients/${clientId}`);
  return {};
}
