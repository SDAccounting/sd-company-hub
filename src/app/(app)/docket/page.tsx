import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { DocketBoard, type DocketTask } from "./board";
import { InboxPanel } from "./inbox-panel";
import { closeItemsFor } from "@/lib/close-daily";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

const NOTICES: Record<string, string> = {
  connected: "Outlook connected. Your inbox has been checked for the first time.",
  declined: "Outlook wasn't connected: access was declined on the Microsoft page.",
  failed: "Couldn't connect Outlook. Try again, and let Brad know if it keeps failing.",
  notconfigured: "Outlook sign-in isn't set up in the Hub yet.",
};

export default async function DocketPage({ searchParams }: { searchParams: Promise<{ person?: string; outlook?: string; why?: string }> }) {
  const access = await getStaffAccess();
  if (!access.staff) return null;
  const isAdmin = access.staff.role === "admin";
  const { person, outlook, why } = await searchParams;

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

  // Whose boards you may look at: admins see everyone's; someone named as a viewer sees just that person's (read-only).
  const { data: grants } = await supabase
    .from("staff_restricted_viewers")
    .select("staff_id")
    .eq("viewer_staff_id", access.staff.id)
    .returns<{ staff_id: string }[]>();
  const viewable = new Set((grants ?? []).map((g) => g.staff_id));
  const canView = (id: string) => id === access.staff!.id || isAdmin || viewable.has(id);
  const viewingId = person && people.some((p) => p.id === person) && canView(person) ? person : access.staff.id;
  const chips = people.filter((p) => canView(p.id));
  const readOnly = viewingId !== access.staff.id && !isAdmin;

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

  // Inbox suggestions are private to each person, so they only load on your own board.
  let inbox: React.ReactNode = null;
  if (viewingId === access.staff.id) {
    const [{ data: conn }, { data: sugg }, { data: clientRows }, { data: queue }] = await Promise.all([
      createAdminClient()
        .from("docket_ms_connections")
        .select("ms_email, last_scan_at, last_error, auto_file, file_backlog_done")
        .eq("staff_id", viewingId)
        .maybeSingle<{ ms_email: string | null; last_scan_at: string | null; last_error: string | null; auto_file: boolean; file_backlog_done: boolean }>(),
      supabase
        .from("docket_suggestions")
        .select("id, msg_key, to_text, from_name, from_email, subject, received_at, web_link, suggested_text, suggested_bucket, suggested_client_id, filed_client_id, suggested_folder_id, suggested_folder_path, filed_folder_path")
        .eq("status", "pending")
        .order("received_at", { ascending: false })
        .returns<{ id: string; msg_key: string; to_text: string | null; from_name: string | null; from_email: string | null; subject: string | null; received_at: string | null; web_link: string | null; suggested_text: string; suggested_bucket: "today" | "week" | "future"; suggested_client_id: string | null; filed_client_id: string | null; suggested_folder_id: string | null; suggested_folder_path: string | null; filed_folder_path: string | null }[]>(),
      supabase.from("clients").select("id, display_name").eq("status", "active").order("display_name").returns<{ id: string; display_name: string }[]>(),
      supabase
        .from("docket_file_queue")
        .select("id, msg_key, to_text, from_name, from_email, subject, received_at, web_link, suggested_folder_id, suggested_folder_path, suggested_client_id")
        .eq("status", "pending")
        .order("received_at", { ascending: false })
        .limit(400)
        .returns<{ id: string; msg_key: string; to_text: string | null; from_name: string | null; from_email: string | null; subject: string | null; received_at: string | null; web_link: string | null; suggested_folder_id: string | null; suggested_folder_path: string | null; suggested_client_id: string | null }[]>(),
    ]);
    inbox = (
      <InboxPanel
        configured={!!(process.env.MS_CLIENT_ID && process.env.MS_TENANT_ID && process.env.MS_CLIENT_SECRET)}
        connection={conn ? { email: conn.ms_email, lastScanAt: conn.last_scan_at, error: conn.last_error, autoFile: conn.auto_file, backlogDone: conn.file_backlog_done } : null}
        filing={(queue ?? []).filter((q) => !(sugg ?? []).some((s) => s.msg_key === q.msg_key)).map((q) => ({ id: q.id, toText: q.to_text ?? "", fromName: q.from_name ?? q.from_email ?? "Unknown sender", subject: q.subject ?? "(no subject)", receivedAt: q.received_at, webLink: q.web_link, folder: q.suggested_folder_path ? { id: q.suggested_folder_id, path: q.suggested_folder_path } : null, clientId: q.suggested_client_id }))}
        suggestions={(sugg ?? []).map((s) => ({
          id: s.id,
          fromName: s.from_name ?? "Unknown sender",
          subject: s.subject ?? "",
          receivedAt: s.received_at,
          webLink: s.web_link,
          text: s.suggested_text,
          bucket: s.suggested_bucket,
          fromEmail: s.from_email ?? "",
          toText: s.to_text ?? "",
          clientId: s.suggested_client_id,
          filedPath: s.filed_folder_path ?? (s.filed_client_id ? "client folder" : null),
          folder: s.suggested_folder_id && s.suggested_folder_path ? { id: s.suggested_folder_id, path: s.suggested_folder_path } : null,
        }))}
        clients={(clientRows ?? []).map((c) => ({ id: c.id, name: c.display_name }))}
        people={people}
        meId={access.staff.id}
        notice={outlook ? `${NOTICES[outlook] ?? ""}${why ? ` Reason: ${why}` : ""}`.trim() || null : null}
      />
    );
  }

  const closeItems = await closeItemsFor(supabase, viewingId).catch(() => []);

  return <DocketBoard closeItems={closeItems} tasks={tasks} people={people} meId={access.staff.id} viewingId={viewingId} chips={chips} readOnly={readOnly} inbox={inbox} />;
}
