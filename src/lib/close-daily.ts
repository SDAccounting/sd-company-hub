import type { SupabaseClient } from "@supabase/supabase-js";

// What the Docket shows from the month-end close: each person's open close tasks that are
// overdue, due today, or due in the next 7 days. Read straight from the close items, so
// ticking one off in either place updates both.

export interface CloseDue {
  id: string;
  closeId: string;
  clientId: string;
  clientName: string;
  title: string;
  phase: string;
  role: "preparer" | "reviewer";
  dueDate: string;
  when: "overdue" | "today" | "soon";
  howTo: string | null;
  emails: { id: string; subject: string; fromName: string; webLink: string | null }[];
}

interface Row {
  id: string;
  close_id: string;
  phase: string;
  title: string;
  due_date: string;
  role: "preparer" | "reviewer";
  assignee_staff_id: string | null;
  how_to: string | null;
  client_closes: { client_id: string; preparer_staff_id: string | null; reviewer_staff_id: string | null; clients: { display_name: string } | null } | null;
  close_item_emails: { id: string; subject: string | null; from_name: string | null; web_link: string | null }[] | null;
}

const addDays = (ymd: string, n: number) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** Today in the firm's time zone as YYYY-MM-DD. */
export function todayToronto(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });
}

export async function closeItemsFor(supabase: SupabaseClient, staffId: string): Promise<CloseDue[]> {
  const today = todayToronto();
  const { data } = await supabase
    .from("close_checklist_items")
    .select(
      "id, close_id, phase, title, due_date, role, assignee_staff_id, how_to, client_closes!inner(client_id, preparer_staff_id, reviewer_staff_id, clients(display_name)), close_item_emails(id, subject, from_name, web_link)",
    )
    .eq("is_done", false)
    .not("due_date", "is", null)
    .gte("due_date", addDays(today, -45))
    .lte("due_date", addDays(today, 7))
    .or(`assignee_staff_id.eq.${staffId},assignee_staff_id.is.null`)
    .order("due_date")
    .limit(500)
    .returns<Row[]>();

  const out: CloseDue[] = [];
  for (const r of data ?? []) {
    const c = r.client_closes;
    if (!c) continue;
    const mine = r.assignee_staff_id ? r.assignee_staff_id === staffId : (r.role === "preparer" ? c.preparer_staff_id : c.reviewer_staff_id) === staffId;
    if (!mine) continue;
    out.push({
      id: r.id,
      closeId: r.close_id,
      clientId: c.client_id,
      clientName: c.clients?.display_name ?? "Client",
      title: r.title,
      phase: r.phase,
      role: r.role,
      dueDate: r.due_date,
      when: r.due_date < today ? "overdue" : r.due_date === today ? "today" : "soon",
      howTo: r.how_to,
      emails: (r.close_item_emails ?? []).map((e) => ({ id: e.id, subject: e.subject ?? "(no subject)", fromName: e.from_name ?? "", webLink: e.web_link })),
    });
  }
  return out;
}
