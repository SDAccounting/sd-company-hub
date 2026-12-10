"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStaffAccess } from "@/lib/access";
import { accessTokenFor, clientFolderId, createSubfolder, forwardMail, graphJson, inboxFolderId, listFolders, messageFolder, moveMail, searchMail, type MailItem, type OutlookFolder } from "@/lib/microsoft";
import { closeMonthDate, formatMonthLabel } from "@/lib/close-tracker";
import { scanForFiling } from "@/lib/docket-filing";
import { isInternalSender, learnSender, loadClientIndex, suggestClient } from "@/lib/email-client-match";
import { scanInbox } from "@/lib/docket-inbox";
import type { Bucket } from "./actions";

const BUCKETS: Bucket[] = ["today", "week", "future"];

async function me() {
  const access = await getStaffAccess();
  return access.staff;
}

/** The "Check inbox now" button. */
export async function scanNow(): Promise<{ message: string }> {
  const staff = await me();
  if (!staff) return { message: "Not signed in." };
  const r = await scanInbox(staff.id, true);
  const pruned = r.ok ? await pruneGoneCards(staff.id).catch(() => ({ cleared: 0 })) : { cleared: 0 };
  revalidatePath("/docket");
  if (!r.ok) return { message: r.error ?? "The inbox check failed." };
  if (r.triage) {
    const t = r.triage;
    return { message: `Sorted ${t.needs_me + t.delegate + t.fyi + t.low} of ${r.checked} emails: ${t.needs_me} need you, ${t.delegate} delegate, ${t.fyi} FYI, ${t.low} low. Details on the Inbox triage page.${pruned.cleared ? ` Cleared ${pruned.cleared} that left your Inbox.` : ""}` };
  }
  return { message: r.added > 0 ? `Checked ${r.checked} emails: ${r.added} look like they need you.` : `Checked ${r.checked} emails: nothing waiting on you.` };
}

export async function acceptSuggestion(id: string, bucket: Bucket, text: string, assigneeId?: string): Promise<{ error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  if (!BUCKETS.includes(bucket)) return { error: "Pick when it's due." };
  const trimmed = text.trim();
  if (!trimmed) return { error: "A task can't be empty." };

  const supabase = await createClient();
  const { data: s } = await supabase
    .from("docket_suggestions")
    .select("from_email, web_link")
    .eq("id", id)
    .eq("staff_id", staff.id)
    .maybeSingle<{ from_email: string | null; web_link: string | null }>();
  if (!s) return { error: "That suggestion is gone." };

  const target = assigneeId || staff.id;
  const { error } = await supabase.from("docket_tasks").insert({
    assignee_staff_id: target,
    created_by_staff_id: staff.id,
    text: trimmed,
    bucket,
    kind: "✉️",
    source: "email",
    from_email: s.from_email,
    // The link only opens in the mailbox it belongs to, so it's only kept on your own tasks.
    web_link: target === staff.id ? s.web_link : null,
    unseen: target !== staff.id,
  });
  if (error) return { error: error.message };
  await supabase.from("docket_suggestions").update({ status: "accepted" }).eq("id", id);
  revalidatePath("/docket");
  return {};
}

export async function dismissSuggestion(id: string): Promise<{ error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const { error } = await supabase.from("docket_suggestions").update({ status: "dismissed" }).eq("id", id).eq("staff_id", staff.id);
  if (error) return { error: error.message };
  revalidatePath("/docket");
  return {};
}

/** Free-text inbox search, for pulling in an email the daily scan skipped. */
export type FolderGuess = { id: string; path: string } | null;

export async function searchInbox(query: string): Promise<{ items?: (MailItem & { clientId: string | null; folder: FolderGuess })[]; error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const q = query.trim();
  if (q.length < 2) return { error: "Type a sender, subject or keyword." };
  try {
    const token = await accessTokenFor(staff.id);
    const items = await searchMail(token, q);
    const ix = await loadClientIndex().catch(() => null);
    const mem = await senderFolders(staff.id, items.map((m) => m.fromEmail));
    return { items: items.map((m) => ({ ...m, clientId: ix ? suggestClient(ix, m.fromEmail, m.subject, m.preview) : null, folder: mem.get(m.fromEmail.toLowerCase()) ?? null })) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The search failed." };
  }
}

export async function addFromSearch(item: { text: string; bucket: Bucket; fromEmail: string; webLink: string; assigneeId?: string }): Promise<{ error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  if (!BUCKETS.includes(item.bucket)) return { error: "Pick when it's due." };
  const text = item.text.trim();
  if (!text) return { error: "A task can't be empty." };
  const supabase = await createClient();
  const target = item.assigneeId || staff.id;
  const { error } = await supabase.from("docket_tasks").insert({
    assignee_staff_id: target,
    created_by_staff_id: staff.id,
    text,
    bucket: item.bucket,
    kind: "✉️",
    source: "email",
    from_email: item.fromEmail || null,
    web_link: target === staff.id ? item.webLink || null : null,
    unseen: target !== staff.id,
  });
  if (error) return { error: error.message };
  revalidatePath("/docket");
  return {};
}

export async function disconnectOutlook(): Promise<{ error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const db = createAdminClient();
  await db.from("docket_ms_connections").delete().eq("staff_id", staff.id);
  await db.from("docket_suggestions").delete().eq("staff_id", staff.id).eq("status", "pending");
  revalidatePath("/docket");
  return {};
}

const RECONNECT = "Forwarding needs one more Microsoft permission. Use 'Reconnect Outlook' at the bottom of this panel, then try again.";

/** Forwards the email to a colleague from your own Outlook and puts the task on their docket. */
async function forwardAndAssign(opts: { messageId: string; toId: string; bucket: Bucket; text: string; note: string; fromEmail: string | null }): Promise<{ error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  if (opts.toId === staff.id) return { error: "Pick someone else to forward it to." };
  if (!BUCKETS.includes(opts.bucket)) return { error: "Pick when it's due." };
  const text = opts.text.trim();
  if (!text) return { error: "A task can't be empty." };

  // Only people on the Hub's staff list (that you're allowed to see) can be forwarded to.
  const supabase = await createClient();
  const { data: person } = await supabase.from("staff").select("email, full_name").eq("id", opts.toId).eq("active", true).maybeSingle<{ email: string; full_name: string }>();
  if (!person?.email) return { error: "That person isn't available to forward to." };

  const note = opts.note.trim();
  const comment = `${note ? note + "\n\n" : ""}— ${staff.full_name} (added to your Docket)`;
  let problem: string | null;
  try {
    problem = await forwardMail(await accessTokenFor(staff.id), opts.messageId, person.email, comment);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't reach Outlook." };
  }
  if (problem === "NEEDS_RECONNECT") return { error: RECONNECT };
  if (problem) return { error: problem };

  const { error } = await supabase.from("docket_tasks").insert({
    assignee_staff_id: opts.toId,
    created_by_staff_id: staff.id,
    text,
    bucket: opts.bucket,
    kind: "✉️",
    source: "email",
    from_email: opts.fromEmail,
    unseen: true,
  });
  if (error) return { error: `The email was forwarded, but the task couldn't be added: ${error.message}` };
  return {};
}

export async function forwardSuggestion(id: string, toId: string, bucket: Bucket, text: string, note: string): Promise<{ error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const { data: s } = await supabase
    .from("docket_suggestions")
    .select("msg_key, from_email")
    .eq("id", id)
    .eq("staff_id", staff.id)
    .maybeSingle<{ msg_key: string; from_email: string | null }>();
  if (!s) return { error: "That suggestion is gone." };

  const r = await forwardAndAssign({ messageId: s.msg_key, toId, bucket, text, note, fromEmail: s.from_email });
  if (r.error) return r;
  await supabase.from("docket_suggestions").update({ status: "accepted" }).eq("id", id);
  revalidatePath("/docket");
  return {};
}

export async function forwardFromSearch(item: { messageId: string; toId: string; bucket: Bucket; text: string; note: string; fromEmail: string }): Promise<{ error?: string }> {
  const r = await forwardAndAssign({ ...item, fromEmail: item.fromEmail || null });
  if (!r.error) revalidatePath("/docket");
  return r;
}

/** Where this person last filed mail from each sender (sender -> folder). */
export async function senderFolders(staffId: string, emails: string[]): Promise<Map<string, { id: string; path: string }>> {
  const list = [...new Set(emails.map((e) => e.toLowerCase()).filter((e) => e && !isInternalSender(e)))];
  const out = new Map<string, { id: string; path: string }>();
  if (!list.length) return out;
  const { data } = await createAdminClient().from("docket_sender_folders").select("sender, folder_id, folder_path").eq("staff_id", staffId).in("sender", list).returns<{ sender: string; folder_id: string; folder_path: string }[]>();
  for (const r of data ?? []) out.set(r.sender, { id: r.folder_id, path: r.folder_path });
  return out;
}

const RECONNECT_FILE = "Filing emails needs one more Microsoft permission. Use 'Reconnect Outlook' at the bottom of this panel, then try again.";

/** The person's real Outlook folders, for the "File under…" picker. */
export async function listMyFolders(): Promise<{ folders?: OutlookFolder[]; error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  try {
    return { folders: await listFolders(await accessTokenFor(staff.id)) };
  } catch (e) {
    const m = e instanceof Error ? e.message : "Couldn't read your folders.";
    return { error: m === "NEEDS_RECONNECT" ? RECONNECT_FILE : m };
  }
}

/** The email's text, fetched from Outlook only when someone opens the drop-down (nothing is stored). */
export async function emailBody(opts: { messageId?: string; suggestionId?: string; queueId?: string }): Promise<{ body?: string; error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const supabase = await createClient();
  let id = opts.messageId ?? "";
  if (opts.suggestionId) {
    const { data } = await supabase.from("docket_suggestions").select("msg_key").eq("id", opts.suggestionId).eq("staff_id", staff.id).maybeSingle<{ msg_key: string }>();
    id = data?.msg_key ?? "";
  } else if (opts.queueId) {
    const { data } = await supabase.from("docket_file_queue").select("msg_key").eq("id", opts.queueId).eq("staff_id", staff.id).maybeSingle<{ msg_key: string }>();
    id = data?.msg_key ?? "";
  }
  if (!id) return { error: "Couldn't find that email." };
  try {
    const token = await accessTokenFor(staff.id);
    const res = await fetch("https://graph.microsoft.com/v1.0/me/messages/" + encodeURIComponent(id) + "?$select=body", {
      headers: { Authorization: "Bearer " + token, Prefer: 'outlook.body-content-type="text"' },
      cache: "no-store",
    });
    if (res.status === 404) return { error: "That email isn't in your mailbox any more." };
    if (!res.ok) return { error: "Outlook said " + res.status + "." };
    const j = (await res.json()) as { body?: { content?: string } };
    const text = (j.body?.content ?? "").split(String.fromCharCode(13)).join("").replace(/\n{3,}/g, "\n\n").trim();
    const more = "\n\n… (open the email in Outlook for the rest)";
    return { body: text.length > 6000 ? text.slice(0, 6000) + more : text || "(No text in this email.)" };
  } catch (e) {
    const m = e instanceof Error ? e.message : "Couldn't load the email.";
    return { error: m === "NEEDS_RECONNECT" ? RECONNECT_FILE : m };
  }
}

export type FileTarget =
  | { kind: "folder"; id: string; path: string }
  | { kind: "client"; clientId: string }
  | { kind: "new"; parentId: string; parentPath: string; name: string };

/**
 * Moves an email into an Outlook folder in the person's own mailbox: an existing folder, a
 * client's folder (inside Inbox/Customers), or a new sub-folder. Remembers where each sender goes.
 * suggestionId is set when the email came from the daily scan.
 */
export async function fileEmail(opts: { messageId?: string; fromEmail?: string; suggestionId?: string; queueId?: string; target: FileTarget }): Promise<{ error?: string; message?: string; webLink?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const supabase = await createClient();

  let messageId = opts.messageId ?? "";
  let fromEmail = opts.fromEmail ?? "";
  if (opts.suggestionId) {
    const { data: sg } = await supabase.from("docket_suggestions").select("msg_key, from_email").eq("id", opts.suggestionId).eq("staff_id", staff.id).maybeSingle<{ msg_key: string; from_email: string | null }>();
    if (!sg) return { error: "That suggestion is gone." };
    messageId = sg.msg_key;
    fromEmail = sg.from_email ?? "";
  }
  if (opts.queueId) {
    const { data: q } = await supabase.from("docket_file_queue").select("msg_key, from_email").eq("id", opts.queueId).eq("staff_id", staff.id).maybeSingle<{ msg_key: string; from_email: string | null }>();
    if (!q) return { error: "That email is no longer in the filing list." };
    messageId = q.msg_key;
    fromEmail = q.from_email ?? "";
  }
  if (!messageId) return { error: "No email to file." };

  const db = createAdminClient();
  try {
    const token = await accessTokenFor(staff.id);
    let folderId: string;
    let path: string;
    let clientId: string | null = null;
    const t = opts.target;
    if (t.kind === "folder") {
      folderId = t.id;
      path = t.path;
    } else if (t.kind === "new") {
      const name = t.name.trim();
      if (!name) return { error: "Type a name for the new folder." };
      folderId = await createSubfolder(token, t.parentId, name);
      path = t.parentPath + "/" + name;
    } else {
      // Read through the person's own session so a restricted client can't be picked by someone who can't see it.
      const { data: client } = await supabase.from("clients").select("id, display_name").eq("id", t.clientId).maybeSingle<{ id: string; display_name: string }>();
      if (!client) return { error: "Pick a client to file it under." };
      clientId = client.id;
      const f = await clientFolderId(token, client.display_name);
      folderId = f.id;
      path = f.path;
    }

    // Note the conversation first: the move gives the email a new id.
    const conv = await graphJson<{ conversationId?: string }>(token, "GET", "/me/messages/" + encodeURIComponent(messageId) + "?$select=conversationId");
    const conversationId = conv.json?.conversationId;

    const moved = await moveMail(token, messageId, folderId);
    if (moved.error === "NEEDS_RECONNECT") return { error: RECONNECT_FILE };
    if (moved.error) return { error: moved.error };

    // Move the rest of the thread still sitting in the Inbox, unless one of those messages
    // has been flagged as something to do (a pending task card): that one stays for the person.
    let threadMoved = 0;
    let threadKept = 0;
    if (conversationId && path !== "Deleted Items") {
      const sib = await graphJson<{ value?: { id: string }[] }>(token, "GET", "/me/mailFolders/inbox/messages?$top=50&$select=id&$filter=" + encodeURIComponent("conversationId eq '" + conversationId.split("'").join("''") + "'"));
      for (const m of sib.json?.value ?? []) {
        if (m.id === messageId) continue;
        const { data: task } = await supabase.from("docket_suggestions").select("id").eq("staff_id", staff.id).eq("msg_key", m.id).eq("status", "pending").limit(1);
        if (task && task.length > 0) { threadKept++; continue; }
        const r = await moveMail(token, m.id, folderId);
        if (r.error) continue;
        threadMoved++;
        await supabase.from("docket_file_queue").update({ status: "filed", filed_path: path, filed_at: new Date().toISOString() }).eq("staff_id", staff.id).eq("msg_key", m.id);
      }
    }

    const email = fromEmail.toLowerCase();
    // Deleting one email says nothing about where the sender's mail belongs, so don't learn it.
    if (email.includes("@") && !isInternalSender(email) && path !== "Deleted Items") {
      const { data: prev } = await db.from("docket_sender_folders").select("folder_id, times").eq("staff_id", staff.id).eq("sender", email).maybeSingle<{ folder_id: string; times: number }>();
      await db.from("docket_sender_folders").upsert({ staff_id: staff.id, sender: email, folder_id: folderId, folder_path: path, times: prev && prev.folder_id === folderId ? prev.times + 1 : 1, updated_at: new Date().toISOString() });
    }
    if (clientId) await learnSender(fromEmail, clientId);
    if (opts.queueId) {
      await supabase.from("docket_file_queue").update({ status: "filed", filed_path: path, filed_at: new Date().toISOString() }).eq("id", opts.queueId).eq("staff_id", staff.id);
    }
    if (opts.suggestionId) {
      await supabase
        .from("docket_suggestions")
        .update({ ...(path === "Deleted Items" ? { status: "dismissed" } : {}), filed_client_id: clientId, filed_folder_path: path, filed_at: new Date().toISOString(), ...(moved.webLink ? { web_link: moved.webLink } : {}), ...(moved.id ? { msg_key: moved.id } : {}) })
        .eq("id", opts.suggestionId)
        .eq("staff_id", staff.id);
    }
    revalidatePath("/docket");
    const extra = threadMoved > 0 ? " Moved " + threadMoved + " other message" + (threadMoved === 1 ? "" : "s") + " from the same thread too." : "";
    const kept = threadKept > 0 ? " Left " + threadKept + " in the thread in your Inbox because " + (threadKept === 1 ? "it's" : "they're") + " waiting on you." : "";
    return { message: "Filed to " + path + "." + extra + kept, webLink: moved.webLink };
  } catch (e) {
    const m = e instanceof Error ? e.message : "Couldn't file the email.";
    return { error: m === "NEEDS_RECONNECT" ? RECONNECT_FILE : m };
  }
}

export interface CloseTaskOption {
  id: string;
  title: string;
  phase: string;
  dueDate: string | null;
  role: string;
}

/** A client's open tasks in the close being worked now (last month's), for the "attach to a close task" picker. */
export async function listCloseTasks(clientId: string): Promise<{ monthLabel?: string; items?: CloseTaskOption[]; error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const monthDate = closeMonthDate();
  const { data: close } = await supabase.from("client_closes").select("id").eq("client_id", clientId).eq("month_date", monthDate).maybeSingle<{ id: string }>();
  const monthLabel = formatMonthLabel(monthDate);
  if (!close) return { monthLabel, items: [] };
  const { data } = await supabase
    .from("close_checklist_items")
    .select("id, title, phase, due_date, role")
    .eq("close_id", close.id)
    .eq("is_done", false)
    .order("sort_order")
    .returns<{ id: string; title: string; phase: string; due_date: string | null; role: string }[]>();
  return { monthLabel, items: (data ?? []).map((i) => ({ id: i.id, title: i.title, phase: i.phase, dueDate: i.due_date, role: i.role })) };
}

/**
 * Attaches an email to a month-end close task (it then shows on the task and on the assignee's
 * Docket), and optionally files it into the client's Outlook folder at the same time.
 */
export async function attachEmailToTask(opts: {
  itemId: string;
  alsoFile: boolean;
  suggestionId?: string;
  email?: { messageId: string; subject: string; fromName: string; fromEmail: string; webLink: string; receivedAt: string };
}): Promise<{ error?: string; message?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const supabase = await createClient();

  const { data: item } = await supabase
    .from("close_checklist_items")
    .select("id, title, client_closes(client_id)")
    .eq("id", opts.itemId)
    .maybeSingle<{ id: string; title: string; client_closes: { client_id: string } | null }>();
  if (!item) return { error: "That task isn't available any more." };
  const clientId = item.client_closes?.client_id ?? null;

  let mail = opts.email ?? null;
  if (opts.suggestionId) {
    const { data: sg } = await supabase
      .from("docket_suggestions")
      .select("subject, from_name, from_email, web_link, received_at")
      .eq("id", opts.suggestionId)
      .eq("staff_id", staff.id)
      .maybeSingle<{ subject: string | null; from_name: string | null; from_email: string | null; web_link: string | null; received_at: string | null }>();
    if (!sg) return { error: "That suggestion is gone." };
    mail = { messageId: "", subject: sg.subject ?? "", fromName: sg.from_name ?? "", fromEmail: sg.from_email ?? "", webLink: sg.web_link ?? "", receivedAt: sg.received_at ?? "" };
  }
  if (!mail) return { error: "No email to attach." };

  // File first, so the link we keep is the one that works after the move.
  let filedNote = "";
  let link = mail.webLink;
  if (opts.alsoFile && clientId) {
    const r = await fileEmail({ messageId: mail.messageId || undefined, suggestionId: opts.suggestionId, fromEmail: mail.fromEmail, target: { kind: "client", clientId } });
    if (r.error) filedNote = " The email could not be filed to the client folder: " + r.error;
    else {
      filedNote = " Filed to the client folder too.";
      if (r.webLink) link = r.webLink;
    }
  }

  const { error } = await supabase.from("close_item_emails").insert({
    item_id: item.id,
    attached_by: staff.id,
    subject: mail.subject.slice(0, 300),
    from_name: mail.fromName,
    from_email: mail.fromEmail,
    web_link: link || null,
    received_at: mail.receivedAt || null,
  });
  if (error) return { error: error.message };
  if (opts.suggestionId) await supabase.from("docket_suggestions").update({ status: "accepted" }).eq("id", opts.suggestionId).eq("staff_id", staff.id);
  revalidatePath("/docket");
  if (clientId) revalidatePath("/close-tracker/" + clientId);
  return { message: "Attached to “" + item.title + "”." + filedNote };
}

/** Brings emails from the Inbox into the filing list with suggested folders. */
export async function scanFiling(mode: "new" | "backlog"): Promise<{ message: string; error?: string }> {
  const staff = await me();
  if (!staff) return { message: "", error: "Not signed in." };
  const r = await scanForFiling(staff.id, mode);
  revalidatePath("/docket");
  if (!r.ok) return { message: "", error: r.error ?? "The scan failed." };
  if (r.checked === 0) return { message: mode === "backlog" ? "You're at the start of your Inbox: nothing older to bring in." : "Nothing new in your Inbox since the last scan." };
  const parts = [`Checked ${r.checked} emails, ${r.queued} added to the filing list`];
  if (r.autoFiled > 0) parts.push(`${r.autoFiled} filed automatically`);
  if (mode === "backlog" && !r.backlogDone) parts.push("press again for older ones");
  return { message: parts.join(", ") + "." };
}

/** Files every pending email that has a suggested folder (up to 40 at a time). */
export async function fileAllSuggested(mode: "folders" | "trash" = "folders"): Promise<{ message?: string; error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("docket_file_queue")
    .select("id, suggested_folder_id, suggested_folder_path, suggested_client_id")
    .eq("staff_id", staff.id)
    .eq("status", "pending")
    .not("suggested_folder_path", "is", null)
    .filter("suggested_folder_path", mode === "trash" ? "eq" : "neq", "Deleted Items")
    .order("received_at", { ascending: false })
    .limit(40)
    .returns<{ id: string; suggested_folder_id: string | null; suggested_folder_path: string; suggested_client_id: string | null }[]>();
  let filed = 0;
  let firstError = "";
  for (const r of rows ?? []) {
    const target: FileTarget | null = r.suggested_folder_id
      ? { kind: "folder", id: r.suggested_folder_id, path: r.suggested_folder_path }
      : r.suggested_client_id
        ? { kind: "client", clientId: r.suggested_client_id }
        : null;
    if (!target) continue;
    const res = await fileEmail({ queueId: r.id, target });
    if (res.error) {
      firstError ||= res.error;
      if (res.error.includes("permission")) break;
    } else filed++;
  }
  revalidatePath("/docket");
  const { count } = await supabase.from("docket_file_queue").select("id", { count: "exact", head: true }).eq("staff_id", staff.id).eq("status", "pending").not("suggested_folder_path", "is", null).filter("suggested_folder_path", mode === "trash" ? "eq" : "neq", "Deleted Items");
  if (filed === 0 && firstError) return { error: firstError };
  return { message: `Filed ${filed} email${filed === 1 ? "" : "s"}.${(count ?? 0) > 0 ? ` ${count} more with suggestions: press again.` : ""}${firstError ? " Some could not be filed: " + firstError : ""}` };
}

export async function skipQueued(id: string): Promise<{ error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const supabase = await createClient();
  const { error } = await supabase.from("docket_file_queue").update({ status: "skipped" }).eq("id", id).eq("staff_id", staff.id);
  if (error) return { error: error.message };
  revalidatePath("/docket");
  return {};
}

export async function setAutoFile(on: boolean): Promise<{ error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  await createAdminClient().from("docket_ms_connections").update({ auto_file: on }).eq("staff_id", staff.id);
  revalidatePath("/docket");
  return {};
}

/** Files several suggestion cards at once (each into the folder the person confirmed). Stops if Outlook needs reconnecting. */
export async function fileMany(items: { suggestionId: string; target: FileTarget }[]): Promise<{ done: number; failed: number; error?: string }> {
  let done = 0;
  let failed = 0;
  for (const it of items.slice(0, 12)) {
    const r = await fileEmail({ suggestionId: it.suggestionId, target: it.target });
    if (r.error) {
      if (r.error === RECONNECT_FILE) return { done, failed, error: r.error };
      failed++;
    } else done++;
  }
  return { done, failed };
}

/**
 * Clears every waiting card whose email is no longer in the Inbox (filed here, filed by hand in Outlook, filed by
 * triage, or deleted), so only what still needs a decision is left. Moves and deletes nothing.
 */
async function pruneGoneCards(staffId: string): Promise<{ cleared: number; error?: string }> {
  const supabase = await createClient();
  const { data: viaDocket, error } = await supabase.from("docket_suggestions").update({ status: "dismissed" }).eq("staff_id", staffId).eq("status", "pending").not("filed_at", "is", null).select("id");
  if (error) return { cleared: 0, error: error.message };
  let cleared = viaDocket?.length ?? 0;
  try {
    const token = await accessTokenFor(staffId);
    const inbox = await inboxFolderId(token);
    const { data: pending } = await supabase.from("docket_suggestions").select("id, msg_key").eq("staff_id", staffId).eq("status", "pending").limit(200);
    const rows = (pending ?? []) as { id: string; msg_key: string }[];
    const gone: string[] = [];
    for (let k = 0; k < rows.length; k += 10) {
      await Promise.all(
        rows.slice(k, k + 10).map(async (r) => {
          const where = await messageFolder(token, r.msg_key).catch(() => null);
          if (where === "gone" || (where && inbox && where !== inbox)) gone.push(r.id);
        }),
      );
    }
    if (gone.length > 0) {
      const { error: e2 } = await supabase.from("docket_suggestions").update({ status: "dismissed" }).eq("staff_id", staffId).in("id", gone);
      if (!e2) cleared += gone.length;
    }
  } catch (e) {
    if (e instanceof Error && e.message === "NEEDS_RECONNECT") return { cleared, error: RECONNECT_FILE };
  }
  return { cleared };
}

/** The Refresh button. */
export async function clearFiledSuggestions(): Promise<{ message?: string; error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const r = await pruneGoneCards(staff.id);
  if (r.error) return { error: r.error };
  revalidatePath("/docket");
  return { message: r.cleared === 0 ? "Nothing to clear: everything here is still in your Inbox." : `Cleared ${r.cleared} email${r.cleared === 1 ? "" : "s"} that are no longer in your Inbox.` };
}
