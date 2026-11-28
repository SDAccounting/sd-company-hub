import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { NewEngagementForm } from "./new-engagement-form";

export const dynamic = "force-dynamic";

export default async function NewEngagementPage() {
  const access = await getStaffAccess();
  if (!access.staff || access.staff.role !== "admin") redirect("/cleanup-ops");

  const supabase = await createClient();
  const { data: clients } = await supabase
    .from("clients")
    .select("id, display_name")
    .neq("status", "archived")
    .order("display_name")
    .returns<{ id: string; display_name: string }[]>();
  const { data: staff } = await supabase
    .from("staff")
    .select("id, full_name")
    .eq("active", true)
    .order("full_name")
    .returns<{ id: string; full_name: string }[]>();

  return (
    <div className="max-w-2xl space-y-4">
      <Link href="/cleanup-ops" className="text-sm text-slate-500 hover:text-slate-900">
        ← Cleanup Ops
      </Link>
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Add engagement</h1>
        <p className="mt-1 text-sm text-slate-500">
          One engagement per client per cleanup year. The standard checklist is added automatically, plus intake,
          categorization and reconciliation steps for every account you list.
        </p>
      </div>
      <NewEngagementForm clients={clients ?? []} staff={staff ?? []} />
    </div>
  );
}
