import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { DocketBoard, type DocketTask } from "./board";

export const dynamic = "force-dynamic";

interface Row {
  id: string;
  assignee_staff_id: string;
  created_by_staff_id: string | null;
  text: string;
  bucket: "today" | "week" | "future";
  done: boolean;
  kind: string;
  source: string;
  web_link: string | null;
  unseen: boolean;
  created_at: string;
}

export default async function DocketPage({ searchParams }: { searchParams: Promise<{ person?: string }> }) {
  const access = await getStaffAccess();
  if (!access.staff) return null;
  const isAdmin = access.staff.role === "admin";
  const { person } = await searchParams;

  const supabase = await createClient();
  const [{ data: rows }, { data: staff }] = await Promise.all([
    supabase
      .from("docket_tasks")
      .select("id, assignee_staff_id, created_by_staff_id, text, bucket, done, kind, source, web_link, unseen, created_at")
      .order("created_at")
      .returns<Row[]>(),
    supabase.from("staff").select("id, full_name").eq("active", true).order("full_name").returns<{ id: string; full_name: string }[]>(),
  ]);

  const people = (staff ?? []).filter((s) => !/\(test\)/i.test(s.full_name)).map((s) => ({ id: s.id, name: s.full_name }));
  const viewingId = isAdmin && person && people.some((p) => p.id === person) ? person : access.staff.id;

  const tasks: DocketTask[] = (rows ?? []).map((r) => ({
    id: r.id,
    text: r.text,
    bucket: r.bucket,
    done: r.done,
    kind: r.kind,
    source: r.source,
    webLink: r.web_link,
    unseen: r.unseen,
    assigneeId: r.assignee_staff_id,
    createdById: r.created_by_staff_id,
    createdAt: r.created_at,
  }));

  return <DocketBoard tasks={tasks} people={people} meId={access.staff.id} viewingId={viewingId} isAdmin={isAdmin} />;
}
