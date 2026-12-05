"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStaffAccess } from "@/lib/access";
import { accessTokenFor, clientFolderId, forwardMail, moveMail, searchMail, type MailItem } from "@/lib/microsoft";
import { learnSender, loadClientIndex, suggestClient } from "@/lib/email-client-match";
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
  revalidatePath("/docket");
  if (!r.ok) return { message: r.error ?? "The inbox check failed." };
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
export async function searchInbox(query: string): Promise<{ items?: (MailItem & { clientId: string | null })[]; error?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  const q = query.trim();
  if (q.length < 2) return { error: "Type a sender, subject or keyword." };
  try {
    const token = await accessTokenFor(staff.id);
    const items = await searchMail(token, q);
    const ix = await loadClientIndex().catch(() => null);
    return { items: items.map((m) => ({ ...m, clientId: ix ? suggestClient(ix, m.fromEmail, m.subject, m.preview) : null })) };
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

/**
 * Moves an email into Inbox > Clients > <client> in the person's own Outlook, and remembers
 * the sender so the next suggestion is better. `suggestionId` is set when it came from the scan.
 */
export async function fileToClient(opts: { messageId?: string; clientId: string; fromEmail?: string; suggestionId?: string }): Promise<{ error?: string; message?: string }> {
  const staff = await me();
  if (!staff) return { error: "Not signed in." };
  // Read through the person's own session so a restricted client can't be picked by someone who can't see it.
  const supabase = await createClient();
  const { data: client } = await supabase.from("clients").select("id, display_name").eq("id", opts.clientId).maybeSingle<{ id: string; display_name: string }>();
  if (!client) return { error: "Pick a client to file it under." };

  let messageId = opts.messageId ?? "";
  let fromEmail = opts.fromEmail ?? "";
  if (opts.suggestionId) {
    const { data: sg } = await supabase.from("docket_suggestions").select("msg_key, from_email").eq("id", opts.suggestionId).eq("staff_id", staff.id).maybeSingle<{ msg_key: string; from_email: string | null }>();
    if (!sg) return { error: "That suggestion is gone." };
    messageId = sg.msg_key;
    fromEmail = sg.from_email ?? "";
  }
  if (!messageId) return { error: "No email to file." };

  const db = createAdminClient();
  try {
    const token = await accessTokenFor(staff.id);
    const { data: cached } = await db.from("docket_client_folders").select("folder_id").eq("staff_id", staff.id).eq("client_id", client.id).maybeSingle<{ folder_id: string }>();
    let folderId = cached?.folder_id;
    let moved = folderId ? await moveMail(token, messageId, folderId) : null;
    // A cached folder the person deleted or renamed in Outlook: rebuild it.
    if (!folderId || (moved?.error && !moved.error.startsWith("That email") && moved.error !== "NEEDS_RECONNECT")) {
      folderId = await clientFolderId(token, client.display_name);
      await db.from("docket_client_folders").upsert({ staff_id: staff.id, client_id: client.id, folder_id: folderId });
      moved = await moveMail(token, messageId, folderId);
    }
    if (moved?.error === "NEEDS_RECONNECT") return { error: "Filing emails needs one more Microsoft permission. Use 'Reconnect Outlook' at the bottom of this panel, then try again." };
    if (moved?.error) return { error: moved.error };

    await learnSender(fromEmail, client.id);
    if (opts.suggestionId) {
      await supabase
        .from("docket_suggestions")
        .update({ filed_client_id: client.id, filed_at: new Date().toISOString(), ...(moved?.webLink ? { web_link: moved.webLink } : {}), ...(moved?.id ? { msg_key: moved.id } : {}) })
        .eq("id", opts.suggestionId)
        .eq("staff_id", staff.id);
    }
    revalidatePath("/docket");
    return { message: `Filed to Clients / ${client.display_name}.` };
  } catch (e) {
    const m = e instanceof Error ? e.message : "Couldn't file the email.";
    if (m === "NEEDS_RECONNECT") return { error: "Filing emails needs one more Microsoft permission. Use 'Reconnect Outlook' at the bottom of this panel, then try again." };
    return { error: m };
  }
}
