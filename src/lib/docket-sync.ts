import { createAdminClient } from "@/lib/supabase/admin";
import { accessTokenFor, inboxFolderId, listFolders, messageFolders } from "@/lib/microsoft";

// Keeps the Docket in step with Outlook. When you file (or delete) an email yourself in Outlook, it no
// longer needs a decision in the Docket: its card, its place in the filing list and its "waiting on you"
// line are all marked done. Moves and deletes nothing in your mailbox: it only reads where messages are.

const FILED_BY_HAND = "(you filed it in Outlook)";
const GONE = "(no longer in your Inbox)";
const TRIAGE_WINDOW_DAYS = 30;
const MAX_PER_KIND = 300;

export interface SyncResult {
  ok: boolean;
  /** Cards (task suggestions) cleared because the email left the Inbox. */
  cards: number;
  /** Filing-list emails marked filed. */
  filing: number;
  /** "Waiting on you" items in the triage marked handled. */
  waiting: number;
  error?: string;
}

export const syncTotal = (r: SyncResult) => r.cards + r.filing + r.waiting;

export async function syncFiledMail(staffId: string): Promise<SyncResult> {
  const db = createAdminClient();
  const empty: SyncResult = { ok: true, cards: 0, filing: 0, waiting: 0 };
  try {
    const now = new Date().toISOString();

    // Cards the Docket itself already filed but left pending (a card stays until someone decides).
    const viaDocket = await db.from("docket_suggestions").update({ status: "dismissed" }).eq("staff_id", staffId).eq("status", "pending").not("filed_at", "is", null).select("id");
    if (viaDocket.error) throw new Error(viaDocket.error.message);
    const cards0 = viaDocket.data?.length ?? 0;

    const since = new Date(Date.now() - TRIAGE_WINDOW_DAYS * 86400000).toISOString();
    const [sugg, queue, waiting] = await Promise.all([
      db.from("docket_suggestions").select("id, msg_key").eq("staff_id", staffId).eq("status", "pending").limit(MAX_PER_KIND).returns<{ id: string; msg_key: string }[]>(),
      db.from("docket_file_queue").select("id, msg_key").eq("staff_id", staffId).eq("status", "pending").limit(MAX_PER_KIND).returns<{ id: string; msg_key: string }[]>(),
      db.from("docket_triage_seen").select("msg_key").eq("staff_id", staffId).in("label", ["needs_me", "delegate"]).is("filed_at", null).gte("created_at", since).limit(MAX_PER_KIND).returns<{ msg_key: string }[]>(),
    ]);
    const ids = [...(sugg.data ?? []).map((r) => r.msg_key), ...(queue.data ?? []).map((r) => r.msg_key), ...(waiting.data ?? []).map((r) => r.msg_key)];
    if (ids.length === 0) return { ...empty, cards: cards0 };

    const token = await accessTokenFor(staffId);
    const inbox = await inboxFolderId(token);
    if (!inbox) return { ...empty, cards: cards0 }; // can't tell where the Inbox is: change nothing
    const where = await messageFolders(token, ids);

    // A message counts as handled when it is gone, or sits in any folder other than the Inbox. "Couldn't say" is left alone.
    const handled = (id: string) => {
      const w = where.get(id);
      return w === "gone" || (typeof w === "string" && w !== inbox);
    };
    const pathOf = new Map<string, string>();
    if ([...where.values()].some((w) => typeof w === "string" && w !== inbox)) {
      for (const f of await listFolders(token).catch(() => [])) pathOf.set(f.id, f.path);
    }
    const label = (id: string) => {
      const w = where.get(id);
      return typeof w === "string" ? pathOf.get(w) ?? FILED_BY_HAND : GONE;
    };

    let cards = cards0;
    for (const r of (sugg.data ?? []).filter((r) => handled(r.msg_key))) {
      const { error } = await db.from("docket_suggestions").update({ status: "dismissed", filed_at: now, filed_folder_path: label(r.msg_key) }).eq("id", r.id).eq("status", "pending");
      if (!error) cards++;
    }
    let filing = 0;
    for (const r of (queue.data ?? []).filter((r) => handled(r.msg_key))) {
      const { error } = await db.from("docket_file_queue").update({ status: "filed", filed_at: now, filed_path: label(r.msg_key) }).eq("id", r.id).eq("status", "pending");
      if (!error) filing++;
    }
    let done = 0;
    for (const r of (waiting.data ?? []).filter((r) => handled(r.msg_key))) {
      const { error } = await db.from("docket_triage_seen").update({ filed_at: now, filed_path: label(r.msg_key) }).eq("staff_id", staffId).eq("msg_key", r.msg_key).is("filed_at", null);
      if (!error) done++;
    }
    return { ok: true, cards, filing, waiting: done };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Couldn't check Outlook.";
    return { ...empty, ok: false, error: message };
  }
}
