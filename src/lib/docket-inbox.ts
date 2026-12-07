import { createAdminClient } from "@/lib/supabase/admin";
import { accessTokenFor, inboxSince, sentSince, type MailItem } from "@/lib/microsoft";
import { isInternalSender, loadClientIndex, suggestClient } from "@/lib/email-client-match";

// The Docket's inbox scan: read what arrived, ask Claude which emails are
// waiting on the person, and store those as suggestions they can accept.

const MODEL = process.env.DOCKET_TRIAGE_MODEL ?? "claude-haiku-5-5";
const MAX_LOOKBACK_MS = 3 * 86400000;
const MIN_LOOKBACK_MS = 86400000;

interface Pick {
  i: number;
  task: string;
  bucket: "today" | "week" | "future";
}

async function triage(emails: MailItem[]): Promise<Pick[]> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY isn't set.");

  const lines = emails
    .map((e, i) => `[${i}] From: ${e.fromName} | Received: ${e.receivedAt} | Subject: ${e.subject} | Preview: ${e.preview.slice(0, 300)}`)
    .join("\n");
  const prompt =
    "You triage an inbox for a staff member at a Canadian bookkeeping and accounting firm. Below are emails that arrived in their inbox. " +
    "Pick only the ones that are waiting on THEM to do something: reply, send a document, review, process, enter, or follow up. " +
    "Skip newsletters, marketing, automated notifications, receipts with nothing to do, pure FYIs, and threads where the last message just says thanks.\n\n" +
    'For each email you pick, write a short task (under 15 words, starting with a verb, naming the client or person) and choose a bucket: "today" if urgent or time-sensitive, "week" for normal requests, "future" for later or low priority.\n\n' +
    'Return ONLY a JSON array, no other text: [{"i": <index>, "task": "<task>", "bucket": "today|week|future"}]. Return [] if nothing needs action.\n\n' +
    `Emails:\n${lines}`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 2500, messages: [{ role: "user", content: prompt }] }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Claude said ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const body = (await res.json()) as { content?: { type: string; text?: string }[] };
  const text = (body.content ?? []).map((c) => c.text ?? "").join("");
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) return [];
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as Pick[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export interface ScanResult {
  ok: boolean;
  added: number;
  checked: number;
  error?: string;
}

/** Scans one person's inbox. `force` is the Check inbox now button: always looks back at least a day. */
export async function scanInbox(staffId: string, force = false): Promise<ScanResult> {
  const db = createAdminClient();
  try {
    const { data: conn } = await db.from("docket_ms_connections").select("last_scan_at").eq("staff_id", staffId).maybeSingle<{ last_scan_at: string | null }>();
    if (!conn) return { ok: false, added: 0, checked: 0, error: "Outlook isn't connected." };

    const now = Date.now();
    let since = conn.last_scan_at ? Date.parse(conn.last_scan_at) : now - MIN_LOOKBACK_MS;
    if (force && now - since < MIN_LOOKBACK_MS) since = now - MIN_LOOKBACK_MS;
    if (!since || now - since > MAX_LOOKBACK_MS) since = now - MAX_LOOKBACK_MS;

    const token = await accessTokenFor(staffId);
    const emails = await inboxSince(token, new Date(since).toISOString());

    // Skip anything already suggested (accepted or dismissed included).
    const { data: known } = await db.from("docket_suggestions").select("msg_key").eq("staff_id", staffId).in("msg_key", emails.map((e) => e.id));
    const seen = new Set((known ?? []).map((k) => k.msg_key));
    // Skip anything you've already replied to: a message you sent in the same conversation after it arrived.
    const sent = await sentSince(token, new Date(since).toISOString()).catch(() => new Map<string, string>());
    const answered = (e: MailItem) => {
      const when = e.conversationId ? sent.get(e.conversationId) : undefined;
      return !!when && when > e.receivedAt;
    };
    const fresh = emails.filter((e) => !seen.has(e.id) && !answered(e)).slice(0, 60);

    let added = 0;
    if (fresh.length > 0) {
      const picks = await triage(fresh);
      const ix = await loadClientIndex().catch(() => null);
      const { data: mem } = await db.from("docket_sender_folders").select("sender, folder_id, folder_path").eq("staff_id", staffId).returns<{ sender: string; folder_id: string; folder_path: string }[]>();
      const folderOf = new Map((mem ?? []).filter((m) => !isInternalSender(m.sender)).map((m) => [m.sender, m]));
      const rows = picks
        .filter((p) => fresh[p.i] && typeof p.task === "string" && p.task.trim())
        .map((p) => {
          const e = fresh[p.i];
          return {
            staff_id: staffId,
            msg_key: e.id,
            from_name: e.fromName,
            from_email: e.fromEmail,
            subject: e.subject,
            preview: e.preview.slice(0, 400),
            received_at: e.receivedAt || null,
            web_link: e.webLink || null,
            suggested_text: p.task.trim().slice(0, 200),
            suggested_bucket: p.bucket === "today" || p.bucket === "future" ? p.bucket : "week",
            suggested_client_id: ix ? suggestClient(ix, e.fromEmail, e.subject, e.preview) : null,
            suggested_folder_id: folderOf.get(e.fromEmail.toLowerCase())?.folder_id ?? null,
            suggested_folder_path: folderOf.get(e.fromEmail.toLowerCase())?.folder_path ?? null,
          };
        });
      if (rows.length > 0) {
        const { error } = await db.from("docket_suggestions").upsert(rows, { onConflict: "staff_id,msg_key", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        added = rows.length;
      }
    }

    await db.from("docket_ms_connections").update({ last_scan_at: new Date(now).toISOString(), last_error: null }).eq("staff_id", staffId);
    return { ok: true, added, checked: emails.length };
  } catch (e) {
    const message = e instanceof Error ? e.message : "The inbox check failed.";
    await db.from("docket_ms_connections").update({ last_error: message }).eq("staff_id", staffId);
    return { ok: false, added: 0, checked: 0, error: message };
  }
}
