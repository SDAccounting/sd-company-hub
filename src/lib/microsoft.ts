import { createHmac, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { open, seal } from "@/lib/secret-box";

// Microsoft sign-in and the read-only mailbox calls the Docket uses.
// Scopes: Mail.Read (read the inbox), offline_access (a refresh token, so the
// daily scan works without anyone signing in), User.Read (who signed in).

export const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app";
export const MS_REDIRECT = `${APP_URL}/api/microsoft/callback`;
// Mail.Send is only used when someone clicks "forward" on an email in Docket. Existing
// connections keep working without it; forwarding asks them to reconnect once.
// Mail.ReadWrite is used only to move an email into a client folder when someone clicks "File to <client>".
const SCOPE = "offline_access Mail.ReadWrite Mail.Send User.Read";

function config() {
  const clientId = process.env.MS_CLIENT_ID;
  const tenant = process.env.MS_TENANT_ID;
  const secret = process.env.MS_CLIENT_SECRET;
  if (!clientId || !tenant || !secret) throw new Error("Microsoft sign-in isn't configured (MS_CLIENT_ID, MS_TENANT_ID, MS_CLIENT_SECRET).");
  return { clientId, tenant, secret };
}

// The "this sign-in started from the Hub" check. The state sent to Microsoft is
// signed with the app secret and carries the person's id and the time, so it
// needs no cookie and survives retries and extra tabs.
export function signState(staffId: string): string {
  const body = `${staffId}.${Date.now()}`;
  const mac = createHmac("sha256", config().secret).update(`ms-state:${body}`).digest("hex").slice(0, 32);
  return `${body}.${mac}`;
}

export function verifyState(state: string | null, staffId: string): string | null {
  if (!state) return "Microsoft didn't send the sign-in check.";
  const parts = state.split(".");
  if (parts.length !== 3) return "The sign-in check was malformed. Try again.";
  const [id, ts, mac] = parts;
  const expected = createHmac("sha256", config().secret).update(`ms-state:${id}.${ts}`).digest("hex").slice(0, 32);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return "The sign-in check didn't verify. Try again.";
  if (id !== staffId) return "This sign-in was started by a different person.";
  if (Date.now() - Number(ts) > 15 * 60 * 1000) return "That sign-in took too long. Try again.";
  return null;
}

export function authorizeUrl(state: string): string {
  const { clientId, tenant } = config();
  const p = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: MS_REDIRECT,
    response_mode: "query",
    scope: SCOPE,
    state,
    prompt: "select_account",
  });
  return `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize?${p}`;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  error?: string;
  error_description?: string;
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const { clientId, tenant, secret } = config();
  const res = await fetch(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    // A refresh keeps the scopes originally granted, so scope is only sent with the first sign-in.
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: secret,
      ...(params.grant_type === "authorization_code" ? { scope: SCOPE, redirect_uri: MS_REDIRECT } : {}),
      ...params,
    }),
    cache: "no-store",
  });
  const json = (await res.json()) as TokenResponse;
  if (!res.ok || !json.access_token) throw new Error(json.error_description?.split("\r")[0] ?? json.error ?? `Microsoft refused (${res.status})`);
  return json;
}

/** Trades the sign-in code for tokens, and stores the refresh token (encrypted). */
export async function completeSignIn(staffId: string, code: string): Promise<{ email: string | null }> {
  const t = await tokenRequest({ grant_type: "authorization_code", code });
  if (!t.refresh_token) throw new Error("Microsoft didn't return a refresh token. Make sure offline_access is granted.");
  const me = await fetch("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", {
    headers: { Authorization: `Bearer ${t.access_token}` },
    cache: "no-store",
  });
  const profile = me.ok ? ((await me.json()) as { mail?: string; userPrincipalName?: string }) : {};
  const email = profile.mail ?? profile.userPrincipalName ?? null;

  const { error } = await createAdminClient()
    .from("docket_ms_connections")
    .upsert({ staff_id: staffId, ms_email: email, refresh_token_enc: seal(t.refresh_token), connected_at: new Date().toISOString(), last_error: null }, { onConflict: "staff_id" });
  if (error) throw new Error(error.message);
  return { email };
}

/** A fresh access token for this person, rotating the stored refresh token. */
export async function accessTokenFor(staffId: string): Promise<string> {
  const db = createAdminClient();
  const { data } = await db.from("docket_ms_connections").select("refresh_token_enc").eq("staff_id", staffId).maybeSingle<{ refresh_token_enc: string }>();
  if (!data) throw new Error("Outlook isn't connected.");
  try {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: open(data.refresh_token_enc) });
    if (t.refresh_token) await db.from("docket_ms_connections").update({ refresh_token_enc: seal(t.refresh_token) }).eq("staff_id", staffId);
    return t.access_token;
  } catch (e) {
    await db.from("docket_ms_connections").update({ last_error: e instanceof Error ? e.message : "Couldn't refresh the Microsoft sign-in." }).eq("staff_id", staffId);
    throw e;
  }
}

export interface MailItem {
  id: string;
  subject: string;
  fromName: string;
  fromEmail: string;
  preview: string;
  receivedAt: string;
  webLink: string;
  conversationId: string;
  /** Who it was sent to (names, shortened), e.g. "Brad, Janice +2". */
  to: string;
  /** Lower-case addresses on the To and Cc lines (used to tell when the person was only CC'd). */
  toAddrs?: string[];
  ccAddrs?: string[];
}

interface GraphMessage {
  id: string;
  subject?: string;
  from?: { emailAddress?: { name?: string; address?: string } };
  toRecipients?: { emailAddress?: { name?: string; address?: string } }[];
  ccRecipients?: { emailAddress?: { name?: string; address?: string } }[];
  bodyPreview?: string;
  receivedDateTime?: string;
  webLink?: string;
  conversationId?: string;
  sentDateTime?: string;
}

const SELECT = "id,subject,from,toRecipients,ccRecipients,bodyPreview,receivedDateTime,webLink,conversationId";

function toItem(m: GraphMessage): MailItem {
  return {
    id: m.id,
    subject: m.subject?.trim() || "(no subject)",
    fromName: m.from?.emailAddress?.name ?? m.from?.emailAddress?.address ?? "Unknown sender",
    fromEmail: m.from?.emailAddress?.address ?? "",
    preview: (m.bodyPreview ?? "").replace(/\s+/g, " ").trim(),
    receivedAt: m.receivedDateTime ?? "",
    webLink: m.webLink ?? "",
    conversationId: m.conversationId ?? "",
    to: toLabel(m.toRecipients),
    toAddrs: addrs(m.toRecipients),
    ccAddrs: addrs(m.ccRecipients),
  };
}

function addrs(list: GraphMessage["toRecipients"]): string[] {
  return (list ?? []).map((r) => (r.emailAddress?.address ?? "").toLowerCase()).filter(Boolean);
}

function toLabel(list: GraphMessage["toRecipients"]): string {
  const names = (list ?? []).map((r) => (r.emailAddress?.name || r.emailAddress?.address || "").split("@")[0].trim()).filter(Boolean);
  if (names.length === 0) return "";
  return names.slice(0, 2).join(", ") + (names.length > 2 ? " +" + (names.length - 2) : "");
}

async function graph(token: string, path: string): Promise<GraphMessage[]> {
  const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
    headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.body-content-type="text"', ConsistencyLevel: "eventual" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Outlook said ${res.status}: ${(await res.text()).slice(0, 160)}`);
  return ((await res.json()) as { value?: GraphMessage[] }).value ?? [];
}

/** Inbox messages that arrived since `sinceIso`, newest first. */
export async function inboxSince(token: string, sinceIso: string, top = 60): Promise<MailItem[]> {
  const filter = encodeURIComponent(`receivedDateTime ge ${sinceIso}`);
  const rows = await graph(token, `/me/mailFolders/inbox/messages?$filter=${filter}&$orderby=receivedDateTime desc&$top=${top}&$select=${SELECT}`);
  return rows.map(toItem);
}

/** Free-text search of everything still in the Inbox folder, any age, newest first. */
export async function searchMail(token: string, query: string, top = 100): Promise<MailItem[]> {
  const clean = query.split("\"").join(" ").split(String.fromCharCode(92)).join(" ").trim();
  const q = encodeURIComponent(`"${clean}"`);
  const rows = await graph(token, `/me/mailFolders/inbox/messages?$search=${q}&$top=${top}&$select=${SELECT}`);
  return rows.map(toItem).sort((x, y) => y.receivedAt.localeCompare(x.receivedAt));
}

/**
 * When the person last sent something in each conversation since `sinceIso`
 * (conversation id -> sent time). Used to skip emails they've already answered.
 */
export async function sentSince(token: string, sinceIso: string): Promise<Map<string, string>> {
  const filter = encodeURIComponent(`sentDateTime ge ${sinceIso}`);
  const rows = await graph(token, `/me/mailFolders/sentitems/messages?$filter=${filter}&$top=100&$select=conversationId,sentDateTime`);
  const latest = new Map<string, string>();
  for (const r of rows) {
    if (!r.conversationId || !r.sentDateTime) continue;
    const prev = latest.get(r.conversationId);
    if (!prev || r.sentDateTime > prev) latest.set(r.conversationId, r.sentDateTime);
  }
  return latest;
}

/**
 * Forwards an email from the person's own mailbox (it shows in their Sent Items).
 * Returns null on success, or a message the person can act on.
 */
export async function forwardMail(token: string, messageId: string, toEmail: string, comment: string): Promise<string | null> {
  const res = await fetch(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}/forward`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ comment, toRecipients: [{ emailAddress: { address: toEmail } }] }),
    cache: "no-store",
  });
  if (res.ok) return null;
  if (res.status === 403 || res.status === 401) return "NEEDS_RECONNECT";
  if (res.status === 404) return "That email isn't in your mailbox any more (it may have been moved or deleted).";
  return `Outlook said ${res.status}: ${(await res.text()).slice(0, 160)}`;
}

export async function graphJson<T>(token: string, method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; json: T | null; text: string }> {
  const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const text = await res.text();
  let json: T | null = null;
  try { json = text ? (JSON.parse(text) as T) : null; } catch { /* not json */ }
  return { ok: res.ok, status: res.status, json, text };
}

/** Finds a child folder by name, or creates it. Returns the folder id. */
export async function ensureFolder(token: string, parentPath: string, name: string): Promise<string> {
  const q = encodeURIComponent(`displayName eq '${name.replace(/'/g, "''")}'`);
  const found = await graphJson<{ value?: { id: string }[] }>(token, "GET", `${parentPath}/childFolders?$filter=${q}&$select=id`);
  if (found.status === 401 || found.status === 403) throw new Error("NEEDS_RECONNECT");
  const id = found.json?.value?.[0]?.id;
  if (id) return id;
  const made = await graphJson<{ id?: string }>(token, "POST", `${parentPath}/childFolders`, { displayName: name });
  if (made.status === 401 || made.status === 403) throw new Error("NEEDS_RECONNECT");
  if (!made.ok || !made.json?.id) throw new Error(`Outlook couldn't create the folder (${made.status}): ${made.text.slice(0, 120)}`);
  return made.json.id;
}

/** Every row of a Graph list, following the next-page links (a folder can hold far more than one page of sub-folders). */
async function allPages<T>(token: string, path: string): Promise<{ rows: T[]; status: number }> {
  const rows: T[] = [];
  let url: string | null = "https://graph.microsoft.com/v1.0" + path;
  let status = 200;
  for (let i = 0; url && i < 30; i++) {
    const res: Response = await fetch(url, { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
    status = res.status;
    if (!res.ok) break;
    const j = (await res.json()) as { value?: T[]; "@odata.nextLink"?: string };
    rows.push(...(j.value ?? []));
    url = j["@odata.nextLink"] ?? null;
  }
  return { rows, status };
}

const folderKey = (x: string) => x.toLowerCase().normalize("NFD").split("&").join(" and ").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * The client's folder inside the person's existing Inbox/Customers folder: matched by name against the
 * folders already there, and created only when none fits. (No separate "Clients" tree.)
 */
export async function clientFolderId(token: string, clientName: string): Promise<{ id: string; path: string }> {
  const customers = await ensureFolder(token, "/me/mailFolders/inbox", "Customers");
  const list = (await allPages<{ id: string; displayName: string }>(token, `/me/mailFolders/${customers}/childFolders?$top=100&$select=id,displayName`)).rows;
  const want = folderKey(clientName);
  const hit =
    list.find((f) => folderKey(f.displayName) === want) ??
    list.find((f) => {
      const n = folderKey(f.displayName);
      return n.length >= 5 && want.length >= 5 && (n.includes(want) || want.includes(n));
    });
  if (hit) return { id: hit.id, path: "Inbox/Customers/" + hit.displayName };
  const id = await ensureFolder(token, `/me/mailFolders/${customers}`, clientName.slice(0, 120));
  return { id, path: "Inbox/Customers/" + clientName };
}

/** Moves an email to a folder. Returns the new message id and link, or an error message ("NEEDS_RECONNECT" when permission is missing). */
export async function moveMail(token: string, messageId: string, folderId: string): Promise<{ id?: string; webLink?: string; error?: string }> {
  const r = await graphJson<{ id?: string; webLink?: string }>(token, "POST", `/me/messages/${encodeURIComponent(messageId)}/move`, { destinationId: folderId });
  if (r.ok) return { id: r.json?.id, webLink: r.json?.webLink };
  if (r.status === 401 || r.status === 403) return { error: "NEEDS_RECONNECT" };
  if (r.status === 404) return { error: "That email isn't in your mailbox any more (it may already have been moved)." };
  return { error: `Outlook said ${r.status}: ${r.text.slice(0, 160)}` };
}

export interface OutlookFolder { id: string; path: string }

interface GraphFolder { id: string; displayName: string; childFolderCount?: number }

/** Every mail folder in the person's mailbox as "Inbox/Leads/Acme" paths (system folders like Junk and Sent left out). */
export async function listFolders(token: string): Promise<OutlookFolder[]> {
  const SKIP = new Set(["Deleted Items", "Junk Email", "Sent Items", "Drafts", "Outbox", "Conversation History", "RSS Feeds", "Sync Issues", "Scheduled", "Clutter"]);
  const get = async (path: string) => {
    const r = await allPages<GraphFolder>(token, `${path}?$top=100&$select=id,displayName,childFolderCount`);
    if (r.status === 401 || r.status === 403) throw new Error("NEEDS_RECONNECT");
    return r.rows;
  };
  const out: OutlookFolder[] = [];
  let level = (await get("/me/mailFolders")).filter((f) => !SKIP.has(f.displayName)).map((f) => ({ f, path: f.displayName }));
  for (let depth = 0; depth < 5 && level.length && out.length < 1500; depth++) {
    for (const x of level) out.push({ id: x.f.id, path: x.path });
    const parents = level.filter((x) => (x.f.childFolderCount ?? 0) > 0);
    const kids = await Promise.all(parents.map(async (x) => (await get(`/me/mailFolders/${x.f.id}/childFolders`)).map((f) => ({ f, path: `${x.path}/${f.displayName}` }))));
    level = kids.flat();
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** Makes (or finds) a sub-folder under any folder; returns its id. */
export async function createSubfolder(token: string, parentId: string, name: string): Promise<string> {
  return ensureFolder(token, `/me/mailFolders/${parentId}`, name.trim().slice(0, 120));
}

/** A page of Inbox messages, newest first, optionally narrowed by a receivedDateTime filter. */
export async function inboxPage(token: string, filter: string | null, top = 100): Promise<MailItem[]> {
  const f = filter ? `$filter=${encodeURIComponent(filter)}&` : "";
  const rows = await graph(token, `/me/mailFolders/inbox/messages?${f}$orderby=receivedDateTime desc&$top=${top}&$select=${SELECT}`);
  return rows.map(toItem);
}

/** One message by id (null if it has been moved or deleted). */
export async function getMail(token: string, messageId: string): Promise<MailItem | null> {
  const res = await fetch(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}?$select=${SELECT}`, {
    headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.body-content-type="text"' },
    cache: "no-store",
  });
  if (!res.ok) return null;
  return toItem((await res.json()) as GraphMessage);
}

// ---- Inbox triage helpers: labels (Outlook categories), drafts, archive. Nothing here sends or deletes. ----

/** Adds an Outlook category to a message, keeping the ones it already has. Returns an error message or null. */
export async function addCategory(token: string, messageId: string, category: string): Promise<string | null> {
  const id = encodeURIComponent(messageId);
  const cur = await graphJson<{ categories?: string[] }>(token, "GET", `/me/messages/${id}?$select=categories`);
  if (cur.status === 401 || cur.status === 403) return "NEEDS_RECONNECT";
  if (!cur.ok) return `Outlook said ${cur.status}: ${cur.text.slice(0, 120)}`;
  const have = cur.json?.categories ?? [];
  if (have.includes(category)) return null;
  const r = await graphJson<unknown>(token, "PATCH", `/me/messages/${id}`, { categories: [...have, category] });
  return r.ok ? null : `Outlook said ${r.status}: ${r.text.slice(0, 120)}`;
}

const escHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Text to HTML in Calibri 11pt: blank lines make paragraphs, single line breaks stay. */
function calibriHtml(text: string): string {
  const style = "font-family:Calibri,sans-serif;font-size:11pt;margin:0 0 11pt 0";
  return text
    .trim()
    .split(/\n\s*\n/)
    .map((p) => `<p style="${style}">${escHtml(p.trim()).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** Puts our text and the signature at the top of a draft, above the quoted original, in Calibri 11. */
async function writeDraftTop(token: string, draftId: string, text: string, signature: string): Promise<string | null> {
  const id = encodeURIComponent(draftId);
  const cur = await graphJson<{ body?: { content?: string } }>(token, "GET", `/me/messages/${id}?$select=body`);
  if (!cur.ok) return `Outlook said ${cur.status}: ${cur.text.slice(0, 120)}`;
  const html = calibriHtml(signature.trim() ? `${text.trim()}\n\n${signature.trim()}` : text);
  const old = cur.json?.body?.content ?? "";
  const m = old.match(/<body[^>]*>/i);
  const content = m ? old.replace(m[0], m[0] + html) : html + old;
  const r = await graphJson<unknown>(token, "PATCH", `/me/messages/${id}`, { body: { contentType: "html", content } });
  return r.ok ? null : `Outlook said ${r.status}: ${r.text.slice(0, 120)}`;
}

/** Saves a reply-all (sender plus everyone on To and Cc, not the person) in Drafts, not sent. Text, then signature, go above the quoted original. */
export async function createReplyDraft(token: string, messageId: string, text: string, signature = ""): Promise<{ id?: string; error?: string }> {
  const r = await graphJson<{ id?: string }>(token, "POST", `/me/messages/${encodeURIComponent(messageId)}/createReplyAll`, {});
  if (r.status === 401 || r.status === 403) return { error: "NEEDS_RECONNECT" };
  if (!r.ok || !r.json?.id) return { error: `Outlook said ${r.status}: ${r.text.slice(0, 120)}` };
  const err = await writeDraftTop(token, r.json.id, text, signature);
  return err ? { error: err } : { id: r.json.id };
}

/** Saves a forward of the message, addressed to one person, in the person's Drafts (not sent). */
export async function createForwardDraft(token: string, messageId: string, toEmail: string, text: string, signature = ""): Promise<{ id?: string; error?: string }> {
  const r = await graphJson<{ id?: string }>(token, "POST", `/me/messages/${encodeURIComponent(messageId)}/createForward`, {
    toRecipients: [{ emailAddress: { address: toEmail } }],
  });
  if (r.status === 401 || r.status === 403) return { error: "NEEDS_RECONNECT" };
  if (!r.ok || !r.json?.id) return { error: `Outlook said ${r.status}: ${r.text.slice(0, 120)}` };
  const err = await writeDraftTop(token, r.json.id, text, signature);
  return err ? { error: err } : { id: r.json.id };
}

/** Moves a message to the Archive folder (never to Deleted Items). */
export async function archiveMail(token: string, messageId: string): Promise<string | null> {
  const r = await moveMail(token, messageId, "archive");
  return r.error ?? null;
}

/** The id of the Inbox folder (to tell whether a message is still in it). */
export async function inboxFolderId(token: string): Promise<string | null> {
  const r = await graphJson<{ id?: string }>(token, "GET", "/me/mailFolders/inbox?$select=id");
  return r.ok ? r.json?.id ?? null : null;
}

/** Which folder a message sits in. "gone" if it was deleted or moved out of reach, null if Outlook couldn't say. */
export async function messageFolder(token: string, messageId: string): Promise<string | "gone" | null> {
  const r = await graphJson<{ parentFolderId?: string }>(token, "GET", `/me/messages/${encodeURIComponent(messageId)}?$select=parentFolderId`);
  if (r.status === 404) return "gone";
  return r.ok ? r.json?.parentFolderId ?? null : null;
}

/**
 * Where each of many messages sits, 20 to a request (Graph $batch). Same answers as messageFolder: a folder id,
 * "gone" (deleted, or moved, which gives the message a new id), or null when Outlook couldn't say.
 */
export async function messageFolders(token: string, ids: string[]): Promise<Map<string, string | "gone" | null>> {
  const out = new Map<string, string | "gone" | null>();
  const unique = [...new Set(ids)];
  for (let k = 0; k < unique.length; k += 20) {
    const chunk = unique.slice(k, k + 20);
    const r = await graphJson<{ responses?: { id: string; status: number; body?: { parentFolderId?: string } }[] }>(token, "POST", "/$batch", {
      requests: chunk.map((id, i) => ({ id: String(i), method: "GET", url: `/me/messages/${encodeURIComponent(id)}?$select=parentFolderId` })),
    });
    if (r.status === 401 || r.status === 403) throw new Error("NEEDS_RECONNECT");
    for (const res of r.json?.responses ?? []) {
      const id = chunk[Number(res.id)];
      if (!id) continue;
      out.set(id, res.status === 404 ? "gone" : res.status === 200 ? res.body?.parentFolderId ?? null : null);
    }
  }
  return out;
}

/**
 * The text of one message (plain text, quoted earlier replies cut off), up to `max` characters.
 * Returns "" if it can't be read.
 */
export async function getMailBody(token: string, messageId: string, max = 4000): Promise<string> {
  const res = await fetch(`https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(messageId)}?$select=body`, {
    headers: { Authorization: `Bearer ${token}`, Prefer: 'outlook.body-content-type="text"' },
    cache: "no-store",
  });
  if (!res.ok) return "";
  const j = (await res.json()) as { body?: { content?: string } };
  let text = (j.body?.content ?? "").replace(/\r/g, "");
  // Cut the quoted thread below the newest message.
  const cut = text.search(/\n\s*(-{2,}\s*Original Message|From:\s.+\n\s*(Sent|Date):|On .{5,120} wrote:)/i);
  if (cut > 200) text = text.slice(0, cut);
  return text.replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}
