import { createAdminClient } from "@/lib/supabase/admin";

// Guesses which client an email belongs to. Order of trust:
//   1. a sender (or sender domain) someone already filed under a client
//   2. the sender's address matching a client's contact email (or its domain, if it isn't a webmail domain)
//   3. a client's name appearing in the subject or preview
// Restricted clients are never suggested (the scan runs with the service key, so it must check here).

const WEBMAIL = new Set(["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "yahoo.ca", "icloud.com", "live.com", "bell.net", "rogers.com", "sympatico.ca", "shaw.ca", "telus.net", "msn.com", "aol.com", "me.com", "protonmail.com"]);
const STOP = new Set(["inc", "ltd", "limited", "corp", "corporation", "co", "the", "and", "of", "holdings", "holding", "group", "services"]);

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const words = (s: string) => norm(s).split(" ").filter((w) => w && !STOP.has(w));

// Mail from the firm itself (staff, the Docket's own notices) is about many clients, so a sender or
// domain match tells us nothing: never learn from it or suggest from it.
const INTERNAL = new Set(["sdaccounting.ca", ...(process.env.INTERNAL_EMAIL_DOMAINS ?? "").toLowerCase().split(",").map((d) => d.trim()).filter(Boolean)]);
export const isInternalSender = (email: string) => INTERNAL.has((email.toLowerCase().split("@")[1] ?? "").trim());

// The Docket's own overdue-items summaries: not tasks, and safe to delete (they're re-sent daily).
const NOTICE = new Set(["docket@sdaccounting.ca", ...(process.env.HUB_NOTICE_SENDERS ?? "").toLowerCase().split(",").map((d) => d.trim()).filter(Boolean)]);
// Also the daily remittance reminders, which go out from the firm address as "SD Accounting".
export const isHubNotice = (m: { fromEmail: string; fromName?: string; subject?: string }) =>
  NOTICE.has(m.fromEmail.toLowerCase().trim()) || (m.fromName === "SD Accounting" && /due soons*[—-]s*Remittances/i.test(m.subject ?? ""));

interface ClientRow { id: string; display_name: string; email: string | null }

export interface ClientIndex {
  clients: ClientRow[];
  byEmail: Map<string, string>;
  byDomain: Map<string, string | null>; // null = ambiguous
  sender: Map<string, string>;
}

export async function loadClientIndex(): Promise<ClientIndex> {
  const db = createAdminClient();
  const [{ data: clients }, { data: map }] = await Promise.all([
    db.from("clients").select("id, display_name, email").eq("status", "active").eq("restricted", false).returns<ClientRow[]>(),
    db.from("docket_sender_client_map").select("sender, client_id").returns<{ sender: string; client_id: string }[]>(),
  ]);
  const list = clients ?? [];
  const ok = new Set(list.map((c) => c.id));
  const byEmail = new Map<string, string>();
  const byDomain = new Map<string, string | null>();
  for (const c of list) {
    for (const e of (c.email ?? "").toLowerCase().split(/[\s,;]+/).filter((x) => x.includes("@"))) {
      byEmail.set(e, c.id);
      const d = e.split("@")[1];
      if (WEBMAIL.has(d)) continue;
      byDomain.set(d, byDomain.has(d) && byDomain.get(d) !== c.id ? null : c.id);
    }
  }
  const sender = new Map<string, string>();
  for (const m of map ?? []) if (ok.has(m.client_id)) sender.set(m.sender, m.client_id);
  return { clients: list, byEmail, byDomain, sender };
}

export function suggestClient(ix: ClientIndex, fromEmail: string, subject: string, preview: string): string | null {
  const email = fromEmail.toLowerCase();
  const domain = email.split("@")[1] ?? "";
  const internal = isInternalSender(email);
  const learned = internal ? undefined : ix.sender.get(email) ?? (domain && !WEBMAIL.has(domain) ? ix.sender.get(`@${domain}`) : undefined);
  if (learned) return learned;
  const direct = internal ? null : (ix.byEmail.get(email) ?? (domain ? ix.byDomain.get(domain) : null));
  if (direct) return direct;

  // Client name in the subject or the start of the message.
  const hay = ` ${norm(`${subject} ${preview.slice(0, 300)}`)} `;
  let best: { id: string; len: number } | null = null;
  let tie = false;
  for (const c of ix.clients) {
    const n = norm(c.display_name);
    const w = words(c.display_name);
    if (n.length < 5 || w.length === 0) continue;
    const hit = hay.includes(` ${n} `) || (w.length >= 2 && w.every((x) => hay.includes(` ${x} `)));
    if (!hit) continue;
    if (!best || n.length > best.len) { best = { id: c.id, len: n.length }; tie = false; }
    else if (n.length === best.len) tie = true;
  }
  return best && !tie ? best.id : null;
}

/** Remembers that mail from this sender belongs to this client. */
export async function learnSender(fromEmail: string, clientId: string): Promise<void> {
  const email = fromEmail.toLowerCase();
  if (!email.includes("@") || isInternalSender(email)) return;
  const db = createAdminClient();
  const domain = email.split("@")[1];
  const keys = [email];
  if (!WEBMAIL.has(domain)) keys.push(`@${domain}`);
  for (const sender of keys) {
    const { data } = await db.from("docket_sender_client_map").select("client_id, times").eq("sender", sender).maybeSingle<{ client_id: string; times: number }>();
    // A domain already tied to a different client stays put (one filing shouldn't override it).
    if (sender.startsWith("@") && data && data.client_id !== clientId) continue;
    await db.from("docket_sender_client_map").upsert({ sender, client_id: clientId, times: data && data.client_id === clientId ? data.times + 1 : 1, updated_at: new Date().toISOString() });
  }
}
