import { createAdminClient } from "@/lib/supabase/admin";
import { suggestFolders } from "@/lib/docket-filing";
import { isInternalSender, loadClientIndex } from "@/lib/email-client-match";
import { createSubfolder, getMail, inboxFolderId, listFolders, messageFolder, moveMail, sentSince, type MailItem } from "@/lib/microsoft";

// Where handled email goes. Only ever a move: never Deleted Items. A folder is used only when it's a
// confident match (where this person already files that sender, or the Hub client the email is about);
// everything else goes to Archive, so nothing is scattered into a guessed folder.

export interface Dest { id: string; path: string }
const ARCHIVE: Dest = { id: "archive", path: "Archive" };

/** FYI mail may go to a known sender/client folder; Low mail (marketing) always goes to Archive. */
export async function pickDestinations(token: string, staffId: string, emails: MailItem[], viaRecipient: Set<string> = new Set()): Promise<Map<string, Dest>> {
  const out = new Map<string, Dest>();
  if (emails.length === 0) return out;
  let sugs: Awaited<ReturnType<typeof suggestFolders>>["sugs"] = [];
  let folders: Awaited<ReturnType<typeof suggestFolders>>["folders"] = [];
  try {
    // A CC'd email is about the person it was sent TO (the client), so match on that address instead of the sender.
    let probes = emails;
    if (viaRecipient.size > 0) {
      const ix = await loadClientIndex().catch(() => null);
      if (ix) {
        probes = emails.map((e) => {
          if (!viaRecipient.has(e.id)) return e;
          const hit = (e.toAddrs ?? []).find((a) => ix.byEmail.has(a) || ix.byDomain.get(a.split("@")[1] ?? "") != null);
          return hit ? { ...e, fromEmail: hit } : e;
        });
      }
    }
    const r = await suggestFolders(token, staffId, probes);
    sugs = r.sugs;
    folders = r.folders;
  } catch {
    sugs = [];
  }
  emails.forEach((e, i) => {
    const s = sugs[i];
    const confident = s && s.folderId && s.path && s.folderId !== "deleteditems" && (s.reason === "sender" || s.reason === "client");
    out.set(e.id, confident ? { id: s.folderId as string, path: s.path as string } : ARCHIVE);
  });
  await followThread(staffId, emails, out, folders);
  return out;
}

/**
 * A reply in a thread (for example "thank you, done" from a teammate) goes where the earlier messages in
 * that conversation were filed, so the whole thread ends up in the client folder. Only replaces an Archive
 * pick or an internal sender's pick, and only with a folder that still exists.
 */
async function followThread(staffId: string, emails: MailItem[], out: Map<string, Dest>, folders: { id: string; path: string }[]): Promise<void> {
  const convs = [...new Set(emails.filter((e) => e.conversationId && (out.get(e.id)?.id === ARCHIVE.id || isInternalSender(e.fromEmail))).map((e) => e.conversationId))];
  if (convs.length === 0 || folders.length === 0) return;
  const { data } = await createAdminClient()
    .from("docket_triage_seen")
    .select("conversation_id, filed_path, filed_at")
    .eq("staff_id", staffId)
    .in("conversation_id", convs)
    .not("filed_path", "is", null)
    .order("filed_at", { ascending: false })
    .limit(200);
  const byConv = new Map<string, string>();
  for (const r of (data ?? []) as { conversation_id: string; filed_path: string }[]) {
    if (r.filed_path === ARCHIVE.path || r.filed_path.startsWith("(") || byConv.has(r.conversation_id)) continue;
    byConv.set(r.conversation_id, r.filed_path);
  }
  for (const e of emails) {
    const path = byConv.get(e.conversationId);
    const f = path ? folders.find((x) => x.path === path) : undefined;
    if (f) out.set(e.id, { id: f.id, path: f.path });
  }
}

/** A new prospect gets their own folder under Leads, named after them (made if it isn't there yet, and the Leads folder itself is made in the Inbox if you don't have one). */
export async function leadFolder(token: string, staffId: string, name: string): Promise<Dest | null> {
  void staffId;
  try {
    const folders = await listFolders(token);
    let leads: { id: string; path: string } | undefined = folders.find((f) => /(^|\/)leads$/i.test(f.path));
    if (!leads) {
      // No Leads folder yet: make one inside the Inbox, next to Customers.
      const inbox = await inboxFolderId(token);
      if (!inbox) return null;
      leads = { id: await createSubfolder(token, inbox, "Leads"), path: "Inbox/Leads" };
    }
    const existing = folders.find((f) => f.path.toLowerCase() === `${leads.path}/${name}`.toLowerCase());
    if (existing) return { id: existing.id, path: existing.path };
    return { id: await createSubfolder(token, leads.id, name), path: `${leads.path}/${name}` };
  } catch {
    return null;
  }
}

export const archiveDest = (): Dest => ARCHIVE;

/**
 * Files Needs Me and Delegate emails once the person has sent their reply or forward (a message of theirs
 * in the same conversation, sent after the original arrived). An email no longer in the Inbox is left
 * alone and just marked done. Returns how many were filed.
 */
export async function fileSentItems(token: string, staffId: string): Promise<number> {
  const db = createAdminClient();
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const { data } = await db
    .from("docket_triage_seen")
    .select("msg_key, conversation_id, received_at")
    .eq("staff_id", staffId)
    .in("label", ["needs_me", "delegate"])
    .is("filed_at", null)
    .gte("created_at", since)
    .not("conversation_id", "is", null)
    .not("received_at", "is", null)
    .limit(100);
  const rows = (data ?? []) as { msg_key: string; conversation_id: string; received_at: string }[];
  if (rows.length === 0) return 0;

  const earliest = rows.map((r) => r.received_at).sort()[0];
  const sent = await sentSince(token, new Date(earliest).toISOString());
  const answered = rows.filter((r) => {
    const w = sent.get(r.conversation_id);
    return !!w && w > r.received_at;
  });
  if (answered.length === 0) return 0;

  const inbox = await inboxFolderId(token);
  const now = () => new Date().toISOString();
  const toMove: { row: (typeof rows)[number]; mail: MailItem }[] = [];
  for (const r of answered) {
    const where = await messageFolder(token, r.msg_key);
    if (where === null) continue; // couldn't tell: try again next time
    if (where === "gone" || (inbox && where !== inbox)) {
      await db.from("docket_triage_seen").update({ filed_at: now(), filed_path: where === "gone" ? "(no longer in your mailbox)" : "(you already filed it)" }).eq("staff_id", staffId).eq("msg_key", r.msg_key);
      continue;
    }
    const mail = await getMail(token, r.msg_key);
    if (mail) toMove.push({ row: r, mail });
  }
  if (toMove.length === 0) return 0;

  const dests = await pickDestinations(token, staffId, toMove.map((m) => m.mail));
  let filed = 0;
  for (const { row, mail } of toMove) {
    const d = dests.get(mail.id) ?? ARCHIVE;
    const moved = await moveMail(token, row.msg_key, d.id);
    if (moved.error === "NEEDS_RECONNECT") break;
    if (moved.error) continue;
    await db.from("docket_triage_seen").update({ filed_at: now(), filed_path: d.path }).eq("staff_id", staffId).eq("msg_key", row.msg_key);
    filed++;
  }
  return filed;
}
