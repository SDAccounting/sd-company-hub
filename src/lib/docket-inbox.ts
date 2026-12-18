import { createAdminClient } from "@/lib/supabase/admin";
import { accessTokenFor, getMail, inboxPage, inboxSince, sentSince, type MailItem } from "@/lib/microsoft";
import { suggestFolders, type Sug } from "@/lib/docket-filing";
import { syncFiledMail } from "@/lib/docket-sync";
import { isHubNotice } from "@/lib/email-client-match";
import { fileSentItems } from "@/lib/docket-triage-file";
import { applyTriage, classifyEmails, loadRoster, loadTriageSettings, triageSeen, type Decision, type Label } from "@/lib/docket-triage";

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
  /** Present when inbox triage ran: how many emails got each label. */
  triage?: Record<Label, number>;
  /** Backlog mode only: emails handled this call, ones still to do, and ones skipped because you already replied. */
  processed?: number;
  remaining?: number;
  skippedAnswered?: number;
}

const BACKLOG_DRAFT_DAYS = 14;

/** Scans one person's inbox. `force` is the Check inbox now button: always looks back at least a day. */
export async function scanInbox(staffId: string, force = false, opts?: { backlog?: { limit: number } }): Promise<ScanResult> {
  const backlog = opts?.backlog;
  const db = createAdminClient();
  try {
    const { data: conn } = await db.from("docket_ms_connections").select("last_scan_at").eq("staff_id", staffId).maybeSingle<{ last_scan_at: string | null }>();
    if (!conn) return { ok: false, added: 0, checked: 0, error: "Outlook isn't connected." };

    const now = Date.now();
    let since = conn.last_scan_at ? Date.parse(conn.last_scan_at) : now - MIN_LOOKBACK_MS;
    if (force && now - since < MIN_LOOKBACK_MS) since = now - MIN_LOOKBACK_MS;
    if (!since || now - since > MAX_LOOKBACK_MS) since = now - MAX_LOOKBACK_MS;

    const token = await accessTokenFor(staffId);
    // Anything you filed or deleted yourself in Outlook no longer needs a decision here.
    if (!backlog) await syncFiledMail(staffId).catch(() => null);
    if (!backlog) await refreshPending(token, staffId).catch(() => null);
    // Backlog mode reads the whole Inbox (newest first), not just the last few days.
    const emails = backlog ? await inboxPage(token, null, 500) : await inboxSince(token, new Date(since).toISOString());

    // With inbox triage on, "already handled" means the triage has labelled it. Otherwise: anything already suggested (accepted or dismissed included).
    const settings = await loadTriageSettings(staffId);
    const triageOn = !!settings?.enabled;
    if (backlog && !triageOn) return { ok: false, added: 0, checked: 0, error: "Turn on inbox triage and save first." };
    const { data: known } = await db.from("docket_suggestions").select("msg_key").eq("staff_id", staffId).in("msg_key", emails.map((e) => e.id));
    const seen = triageOn ? await triageSeen(staffId, emails.map((e) => e.id)) : new Set((known ?? []).map((k) => k.msg_key));
    // Skip anything you've already replied to: a message you sent in the same conversation after it arrived.
    const oldest = emails.map((e) => e.receivedAt).filter(Boolean).sort()[0];
    const sentFrom = backlog && oldest ? Math.max(Date.parse(oldest), now - 120 * 86400000) : since;
    const sent = await sentSince(token, new Date(sentFrom).toISOString()).catch(() => new Map<string, string>());
    const answered = (e: MailItem) => {
      const when = e.conversationId ? sent.get(e.conversationId) : undefined;
      return !!when && when > e.receivedAt;
    };
    const unseen = emails.filter((e) => !seen.has(e.id) && !isHubNotice(e));
    const candidates = unseen.filter((e) => !answered(e));
    const fresh = candidates.slice(0, backlog ? backlog.limit : 60);
    const skippedAnswered = unseen.length - candidates.length;

    let added = 0;
    let decisions = new Map<string, Decision>();
    let roster: Awaited<ReturnType<typeof loadRoster>> = [];
    let meName = "";
    if (fresh.length > 0) {
      let picks: Pick[];
      if (triageOn && settings) {
        const { data: meRow } = await db.from("staff").select("full_name, email").eq("id", staffId).maybeSingle<{ full_name: string; email: string }>();
        roster = await loadRoster(staffId);
        meName = meRow?.full_name ?? "";
        decisions = await classifyEmails(fresh, settings, { name: meRow?.full_name ?? "the user", email: meRow?.email ?? "" }, roster);
        // Needs Me emails become the usual Docket cards.
        picks = fresh.flatMap((e, i) => {
          const d = decisions.get(e.id);
          return d && d.label === "needs_me" ? [{ i, task: d.task || `Reply to ${e.fromName}: ${e.subject}`.slice(0, 120), bucket: d.bucket }] : [];
        });
      } else {
        picks = await triage(fresh);
      }
      const chosen = picks.filter((p) => fresh[p.i] && typeof p.task === "string" && p.task.trim()).map((p) => ({ p, e: fresh[p.i] }));
      const sugs: Sug[] = chosen.length ? (await suggestFolders(token, staffId, chosen.map((c) => c.e)).catch(() => ({ sugs: [] as Sug[] }))).sugs : [];
      const rows = chosen.map(({ p, e }, k) => {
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
            to_text: e.to || null,
            suggested_client_id: sugs[k]?.clientId ?? null,
            suggested_folder_id: sugs[k]?.folderId ?? null,
            suggested_folder_path: sugs[k]?.path ?? null,
          };
        });
      if (rows.length > 0) {
        const { error } = await db.from("docket_suggestions").upsert(rows, { onConflict: "staff_id,msg_key", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        added = rows.length;
      }
    }

    // Labels, drafts and (if opted in) archiving happen after the cards are saved, so a failure here never loses a card.
    let triageCounts: Record<Label, number> | undefined;
    let triageNote: string | null = null;
    if (triageOn && settings && decisions.size > 0) {
      const draftSince = backlog ? new Date(now - BACKLOG_DRAFT_DAYS * 86400000).toISOString() : undefined;
      const r = await applyTriage({ token, staffId, emails: fresh, decisions, settings, roster, checked: fresh.length, draftSince, meName });
      triageCounts = r.counts;
      if (r.notes.some((n) => n.startsWith("Outlook needs to be reconnected"))) triageNote = "Outlook needs to be reconnected so labels and drafts can be saved.";
    }

    // Needs Me / Delegate emails the person has since replied to or forwarded get filed away.
    if (triageOn && settings?.file_sent) await fileSentItems(token, staffId).catch(() => 0);

    if (backlog) {
      const handled = triageCounts ? triageCounts.needs_me + triageCounts.delegate + triageCounts.fyi + triageCounts.low : 0;
      return { ok: true, added, checked: emails.length, triage: triageCounts, processed: handled, remaining: Math.max(0, candidates.length - handled), skippedAnswered };
    }
    await db.from("docket_ms_connections").update({ last_scan_at: new Date(now).toISOString(), last_error: triageNote }).eq("staff_id", staffId);
    return { ok: true, added, checked: emails.length, triage: triageCounts };
  } catch (e) {
    const message = e instanceof Error ? e.message : "The inbox check failed.";
    await db.from("docket_ms_connections").update({ last_error: message }).eq("staff_id", staffId);
    return { ok: false, added: 0, checked: 0, error: message };
  }
}

/** Re-works the folder suggestion and recipients of cards already waiting (they were made before the rules improved). */
async function refreshPending(token: string, staffId: string): Promise<void> {
  const db = createAdminClient();
  const { data: rows } = await db
    .from("docket_suggestions")
    .select("id, msg_key")
    .eq("staff_id", staffId)
    .eq("status", "pending")
    .or("suggested_folder_path.is.null,to_text.is.null")
    .limit(30)
    .returns<{ id: string; msg_key: string }[]>();
  const mails: { id: string; mail: MailItem }[] = [];
  for (const r of rows ?? []) {
    const mail = await getMail(token, r.msg_key);
    if (mail) mails.push({ id: r.id, mail });
  }
  if (mails.length === 0) return;
  const { sugs } = await suggestFolders(token, staffId, mails.map((m) => m.mail));
  for (let k = 0; k < mails.length; k++) {
    await db
      .from("docket_suggestions")
      .update({ to_text: mails[k].mail.to || "", suggested_client_id: sugs[k]?.clientId ?? null, suggested_folder_id: sugs[k]?.folderId ?? null, suggested_folder_path: sugs[k]?.path ?? null })
      .eq("id", mails[k].id);
  }
}
