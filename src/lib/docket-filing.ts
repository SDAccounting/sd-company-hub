import { createAdminClient } from "@/lib/supabase/admin";
import { accessTokenFor, graphJson, inboxPage, listFolders, moveMail, type MailItem, type OutlookFolder } from "@/lib/microsoft";
import { isHubNotice, isInternalSender, loadClientIndex, suggestClient } from "@/lib/email-client-match";

// The filing scan: brings emails from the Inbox into the filing queue with a suggested folder.
//   "new"     = everything that arrived since the last scan
//   "backlog" = the next 100 older emails still in the Inbox (press again to go deeper)

const MODEL = process.env.DOCKET_TRIAGE_MODEL ?? "claude-haiku-5-5";
const PAGE = 100;

const key = (x: string) => x.toLowerCase().normalize("NFD").split("&").join(" and ").replace(/[^a-z0-9]+/g, " ").trim();

/** The existing folder inside Inbox/Customers that fits this client name, if any. */
function customerFolder(folders: OutlookFolder[], name: string): OutlookFolder | null {
  const want = key(name);
  const kids = folders.filter((f) => f.path.startsWith("Inbox/Customers/") && f.path.split("/").length === 3);
  return (
    kids.find((f) => key(f.path.split("/")[2]) === want) ??
    kids.find((f) => {
      const n = key(f.path.split("/")[2]);
      return n.length >= 5 && want.length >= 5 && (n.includes(want) || want.includes(n));
    }) ??
    null
  );
}

async function aiFolders(emails: MailItem[], folders: OutlookFolder[]): Promise<Map<number, OutlookFolder>> {
  const out = new Map<number, OutlookFolder>();
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || emails.length === 0 || folders.length === 0) return out;
  const byPath = new Map(folders.map((f) => [f.path, f]));
  const list = folders.slice(0, 500).map((f) => f.path).join("\n");
  const lines = emails.map((e, i) => `[${i}] From: ${e.fromName} <${e.fromEmail}>${isInternalSender(e.fromEmail) ? " (STAFF)" : ""} | To: ${e.to || "?"} | Subject: ${e.subject} | ${e.preview.slice(0, 200)}`).join("\n");
  const prompt =
    "You help a Canadian bookkeeping firm owner file emails into their existing Outlook folders. " +
    "Below is the list of their folders, then emails. For each email, pick the ONE existing folder it clearly belongs in (the same client, customer or lead, judged by the sender, company name and subject). " +
    "An email from a STAFF member is usually about a client: file it under the client it discusses (named in the subject or text), not under the staff member. " +
    "If you are not confident, use null. Never invent a folder: copy a path exactly from the list.\n\n" +
    `Folders:\n${list}\n\nEmails:\n${lines}\n\n` +
    'Return ONLY a JSON array: [{"i": <index>, "folder": "<exact folder path or null>"}]';
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 3000, messages: [{ role: "user", content: prompt }] }),
    cache: "no-store",
  });
  if (!res.ok) return out;
  const body = (await res.json()) as { content?: { text?: string }[] };
  const text = (body.content ?? []).map((c) => c.text ?? "").join("");
  const a = text.indexOf("[");
  const b = text.lastIndexOf("]");
  if (a < 0 || b < a) return out;
  try {
    for (const p of JSON.parse(text.slice(a, b + 1)) as { i: number; folder: string | null }[]) {
      const f = p.folder ? byPath.get(p.folder) : undefined;
      if (f && emails[p.i]) out.set(p.i, f);
    }
  } catch {
    /* ignore a malformed answer: those emails just get no suggestion */
  }
  return out;
}

const WEBMAIL = new Set(["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "yahoo.ca", "icloud.com", "live.com", "bell.net", "rogers.com", "sympatico.ca", "shaw.ca", "telus.net", "msn.com", "aol.com", "me.com", "protonmail.com"]);

/**
 * For each sender with no other suggestion: search the mailbox for earlier emails from them (or, for a
 * company address, from anyone at that company) and see which folder those were filed in.
 */
async function historyFolders(token: string, senders: string[], folders: OutlookFolder[]): Promise<Map<string, OutlookFolder>> {
  const byId = new Map(folders.filter((f) => f.path !== "Inbox").map((f) => [f.id, f]));
  const out = new Map<string, OutlookFolder>();
  const list = [...new Set(senders.map((e) => e.toLowerCase()).filter((e) => e.includes("@") && !isInternalSender(e)))].slice(0, 30);
  const lookup = async (term: string): Promise<OutlookFolder | null> => {
    const r = await graphJson<{ value?: { parentFolderId?: string }[] }>(token, "GET", `/me/messages?$search=${encodeURIComponent('"from:' + term + '"')}&$top=25&$select=parentFolderId`);
    const count = new Map<string, number>();
    for (const m of r.json?.value ?? []) if (m.parentFolderId && byId.has(m.parentFolderId)) count.set(m.parentFolderId, (count.get(m.parentFolderId) ?? 0) + 1);
    const best = [...count].sort((a, b) => b[1] - a[1])[0];
    return best ? (byId.get(best[0]) ?? null) : null;
  };
  for (let i = 0; i < list.length; i += 5) {
    await Promise.all(
      list.slice(i, i + 5).map(async (email) => {
        let f = await lookup(email);
        const domain = email.split("@")[1];
        if (!f && domain && !WEBMAIL.has(domain)) f = await lookup(domain);
        if (f) out.set(email, f);
      }),
    );
  }
  return out;
}

export type Sug = { folderId: string | null; path: string | null; clientId: string | null; reason: "sender" | "client" | "ai" | null; autoOk: boolean };

/**
 * Suggests a folder for each email: where this person already files that sender, else the Hub client
 * the email is about (staff emails about a client count), else Claude matching it to their folders.
 */
export async function suggestFolders(token: string, staffId: string, emails: MailItem[]): Promise<{ sugs: Sug[]; folders: OutlookFolder[] }> {
  const db = createAdminClient();
  const folders = await listFolders(token);
  const validIds = new Set(folders.map((f) => f.id));
  const { data: mem } = await db
    .from("docket_sender_folders")
    .select("sender, folder_id, folder_path, times")
    .eq("staff_id", staffId)
    .returns<{ sender: string; folder_id: string; folder_path: string; times: number }[]>();
  const bySender = new Map((mem ?? []).filter((m) => validIds.has(m.folder_id) && !isInternalSender(m.sender)).map((m) => [m.sender, m]));
  const ix = await loadClientIndex().catch(() => null);

  const sugs: Sug[] = emails.map((e) => {
    if (isHubNotice(e)) return { folderId: "deleteditems", path: "Deleted Items", clientId: null, reason: "sender", autoOk: true };
    const m = bySender.get(e.fromEmail.toLowerCase());
    if (m) return { folderId: m.folder_id, path: m.folder_path, clientId: null, reason: "sender", autoOk: m.times >= 2 };
    const clientId = ix ? suggestClient(ix, e.fromEmail, e.subject, e.preview) : null;
    const client = clientId ? ix!.clients.find((c) => c.id === clientId) : null;
    if (client) {
      const f = customerFolder(folders, client.display_name);
      return { folderId: f?.id ?? null, path: f?.path ?? "Inbox/Customers/" + client.display_name, clientId, reason: "client", autoOk: false };
    }
    return { folderId: null, path: null, clientId: null, reason: null, autoOk: false };
  });

  // Where earlier emails from the same sender (or the same company's domain) were filed.
  const hist = await historyFolders(token, emails.filter((e, i) => !sugs[i].reason).map((e) => e.fromEmail), folders).catch(() => new Map<string, OutlookFolder>());
  emails.forEach((e, i) => {
    if (sugs[i].reason) return;
    const f = hist.get(e.fromEmail.toLowerCase());
    if (f) sugs[i] = { folderId: f.id, path: f.path, clientId: null, reason: "sender", autoOk: false };
  });

  // Claude handles what's left, in batches of 40.
  const open = emails.map((e, i) => ({ e, i })).filter(({ i }) => !sugs[i].reason);
  for (let k = 0; k < open.length; k += 40) {
    const chunk = open.slice(k, k + 40);
    const picks = await aiFolders(chunk.map((c) => c.e), folders).catch(() => new Map<number, OutlookFolder>());
    for (const [j, f] of picks) sugs[chunk[j].i] = { folderId: f.id, path: f.path, clientId: null, reason: "ai", autoOk: false };
  }

  return { sugs, folders };
}

export interface FilingResult {
  ok: boolean;
  checked: number;
  queued: number;
  autoFiled: number;
  backlogDone: boolean;
  error?: string;
}

export async function scanForFiling(staffId: string, mode: "new" | "backlog" = "new"): Promise<FilingResult> {
  const db = createAdminClient();
  const fail = (error: string): FilingResult => ({ ok: false, checked: 0, queued: 0, autoFiled: 0, backlogDone: false, error });
  try {
    const { data: conn } = await db
      .from("docket_ms_connections")
      .select("file_newest_at, file_oldest_at, file_backlog_done, auto_file")
      .eq("staff_id", staffId)
      .maybeSingle<{ file_newest_at: string | null; file_oldest_at: string | null; file_backlog_done: boolean; auto_file: boolean }>();
    if (!conn) return fail("Outlook isn't connected.");

    const token = await accessTokenFor(staffId);
    const filter =
      mode === "backlog"
        ? conn.file_oldest_at ? `receivedDateTime lt ${new Date(conn.file_oldest_at).toISOString()}` : null
        : conn.file_newest_at ? `receivedDateTime gt ${new Date(conn.file_newest_at).toISOString()}` : null;
    const top = mode === "new" && conn.file_newest_at ? 200 : PAGE;
    const emails = await inboxPage(token, filter, top);

    if (emails.length === 0) {
      if (mode === "backlog") await db.from("docket_ms_connections").update({ file_backlog_done: true }).eq("staff_id", staffId);
      return { ok: true, checked: 0, queued: 0, autoFiled: 0, backlogDone: mode === "backlog" || conn.file_backlog_done };
    }

    // Move the scan bounds first so a failure part-way doesn't loop on the same page.
    const times = emails.map((e) => e.receivedAt).filter(Boolean).sort();
    const bounds: Record<string, string | boolean> = {};
    if (!conn.file_newest_at || times[times.length - 1] > conn.file_newest_at) bounds.file_newest_at = times[times.length - 1];
    if (!conn.file_oldest_at || times[0] < conn.file_oldest_at) bounds.file_oldest_at = times[0];
    if (mode === "backlog" && emails.length < top) bounds.file_backlog_done = true;
    if (Object.keys(bounds).length) await db.from("docket_ms_connections").update(bounds).eq("staff_id", staffId);

    const { data: known } = await db.from("docket_file_queue").select("msg_key").eq("staff_id", staffId).in("msg_key", emails.map((e) => e.id));
    const seen = new Set((known ?? []).map((k) => k.msg_key));
    const fresh = emails.filter((e) => !seen.has(e.id));
    if (fresh.length === 0) return { ok: true, checked: emails.length, queued: 0, autoFiled: 0, backlogDone: !!bounds.file_backlog_done || conn.file_backlog_done };

    const { sugs } = await suggestFolders(token, staffId, fresh);

    const rows = fresh.map((e, i) => ({
      staff_id: staffId,
      msg_key: e.id,
      from_name: e.fromName,
      from_email: e.fromEmail,
      subject: e.subject,
      preview: e.preview.slice(0, 300),
      to_text: e.to || null,
      received_at: e.receivedAt || null,
      web_link: e.webLink || null,
      suggested_folder_id: sugs[i].folderId,
      suggested_folder_path: sugs[i].path,
      suggested_client_id: sugs[i].clientId,
      reason: sugs[i].reason,
    }));
    const { error } = await db.from("docket_file_queue").upsert(rows, { onConflict: "staff_id,msg_key", ignoreDuplicates: true });
    if (error) throw new Error(error.message);

    // Optional: file straight away what this person has already filed the same way twice before.
    let autoFiled = 0;
    if (conn.auto_file) {
      for (let i = 0; i < fresh.length; i++) {
        const s = sugs[i];
        if (!(s.reason === "sender" && s.autoOk && s.folderId)) continue;
        const moved = await moveMail(token, fresh[i].id, s.folderId);
        if (moved.error) continue;
        await db.from("docket_file_queue").update({ status: "filed", filed_path: s.path, filed_at: new Date().toISOString() }).eq("staff_id", staffId).eq("msg_key", fresh[i].id);
        autoFiled++;
      }
    }
    return { ok: true, checked: emails.length, queued: rows.length - autoFiled, autoFiled, backlogDone: !!bounds.file_backlog_done || conn.file_backlog_done };
  } catch (e) {
    return fail(e instanceof Error ? e.message : "The filing scan failed.");
  }
}
