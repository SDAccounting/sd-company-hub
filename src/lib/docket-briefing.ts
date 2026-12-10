import { createAdminClient } from "@/lib/supabase/admin";
import { sendResend } from "@/lib/remit-reminders";

// The morning briefing email for inbox triage: what's still waiting on you, what was filed for you
// since the last briefing (so you can check nothing was misfiled), deadlines spotted, and anything
// the sorter wasn't sure about. Sent to the person's own Hub email address. Skipped on a quiet day.

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface Row {
  msg_key: string;
  label: "needs_me" | "delegate" | "fyi" | "low";
  from_name: string | null;
  subject: string | null;
  web_link: string | null;
  received_at: string | null;
  task: string | null;
  deadline: string | null;
  unsure: boolean;
  draft_made: boolean;
  created_at: string;
  filed_at: string | null;
  filed_path: string | null;
  cc_only: boolean;
}

const COLS = "msg_key, label, from_name, subject, web_link, received_at, task, deadline, unsure, draft_made, created_at, filed_at, filed_path, cc_only";

function line(r: Row, extra = ""): string {
  const who = esc(r.from_name ?? "Unknown sender");
  const head = r.web_link ? `<a href="${esc(r.web_link)}" style="color:#047857;font-weight:600">${who}</a>` : `<b>${who}</b>`;
  const what = esc((r.task || r.subject || "").slice(0, 140));
  return `<li style="margin:3px 0">${head}: ${what}${extra}</li>`;
}

function section(title: string, rows: string[]): string {
  if (rows.length === 0) return "";
  return `<h3 style="margin:18px 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#64748b">${title} (${rows.length})</h3><ul style="margin:0;padding-left:18px">${rows.join("")}</ul>`;
}

export async function sendTriageBriefing(staffId: string): Promise<{ sent: boolean; reason?: string }> {
  const db = createAdminClient();
  const { data: s } = await db.from("docket_triage_settings").select("enabled, briefing_email, last_briefing_at").eq("staff_id", staffId).maybeSingle<{ enabled: boolean; briefing_email: boolean; last_briefing_at: string | null }>();
  if (!s || !s.enabled || !s.briefing_email) return { sent: false, reason: "off" };
  const { data: me } = await db.from("staff").select("full_name, email").eq("id", staffId).maybeSingle<{ full_name: string; email: string }>();
  if (!me) return { sent: false, reason: "no staff row" };

  const now = new Date();
  const last = s.last_briefing_at ?? new Date(now.getTime() - 36 * 3600000).toISOString();
  const waitSince = new Date(now.getTime() - 14 * 86400000).toISOString();

  const [{ data: waitingRaw }, { data: newRaw }, { data: filedRaw }] = await Promise.all([
    db.from("docket_triage_seen").select(COLS).eq("staff_id", staffId).in("label", ["needs_me", "delegate"]).is("filed_at", null).gte("created_at", waitSince).order("received_at", { ascending: true }).limit(60),
    db.from("docket_triage_seen").select(COLS).eq("staff_id", staffId).gt("created_at", last).limit(300),
    db.from("docket_triage_seen").select(COLS).eq("staff_id", staffId).gt("filed_at", last).order("filed_at", { ascending: false }).limit(300),
  ]);
  const waiting = (waitingRaw ?? []) as Row[];
  const fresh = (newRaw ?? []) as Row[];
  const filed = ((filedRaw ?? []) as Row[]).filter((r) => !r.cc_only);
  // Emails where you were only CC'd (usually a client's mail): filed for you, listed here so you still see them.
  const ccd = fresh.filter((r) => r.cc_only);

  const counts = { needs_me: 0, delegate: 0, fyi: 0, low: 0 };
  for (const r of fresh) counts[r.label]++;
  const total = counts.needs_me + counts.delegate + counts.fyi + counts.low;

  const needsMe = waiting.filter((r) => r.label === "needs_me");
  const delegated = waiting.filter((r) => r.label === "delegate");
  const deadlines = [...waiting, ...fresh.filter((r) => !r.filed_at)].filter((r, i, a) => r.deadline && a.findIndex((x) => x.msg_key === r.msg_key) === i);
  const unsure = fresh.filter((r) => r.unsure);

  // Filed for you, grouped by where it went, so a wrong folder is easy to spot.
  const byFolder = new Map<string, Row[]>();
  for (const r of filed) byFolder.set(r.filed_path ?? "(unknown)", [...(byFolder.get(r.filed_path ?? "(unknown)") ?? []), r]);
  const filedHtml = [...byFolder.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([path, rows]) => {
      const shown = rows.slice(0, 12).map((r) => `<li style="margin:2px 0">${esc(r.from_name ?? "Unknown")}: ${esc((r.subject ?? "").slice(0, 110))} <span style="color:#94a3b8">· ${r.label === "fyi" ? "FYI" : r.label === "low" ? "Low" : "sent, now filed"}</span></li>`).join("");
      const more = rows.length > 12 ? `<li style="color:#94a3b8">…and ${rows.length - 12} more</li>` : "";
      return `<div style="margin:8px 0 2px;font-weight:600">${esc(path)} <span style="color:#64748b;font-weight:400">(${rows.length})</span></div><ul style="margin:0;padding-left:18px">${shown}${more}</ul>`;
    })
    .join("");

  const quiet = ccd.length === 0 && waiting.length === 0 && filed.length === 0 && deadlines.length === 0 && unsure.length === 0 && total === 0;
  if (quiet) {
    await db.from("docket_triage_settings").update({ last_briefing_at: now.toISOString() }).eq("staff_id", staffId);
    return { sent: false, reason: "quiet" };
  }

  const first = esc(me.full_name.split(" ")[0] || "there");
  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#0f172a;line-height:1.45;max-width:640px">
  <h2 style="margin:0 0 6px">Inbox briefing</h2>
  <p style="margin:0 0 4px">Morning ${first}. Since the last briefing I sorted ${total} email${total === 1 ? "" : "s"}: ${counts.needs_me} need you, ${counts.delegate} to delegate, ${counts.fyi} FYI, ${counts.low} low.</p>
  ${section("You were CC'd (nothing asked of you)", ccd.map((r) => line(r, ` <span style="color:#94a3b8">· ${r.filed_path ? `filed in ${esc(r.filed_path)}` : "left in your Inbox"}</span>${r.deadline ? ` <span style="color:#b91c1c">· ${esc(r.deadline)}</span>` : ""}`)))}
  ${section("Still waiting on you", needsMe.map((r) => line(r, r.draft_made ? ` <span style="color:#94a3b8">· reply draft in Drafts</span>` : "")))}
  ${section("Delegate drafts not sent yet", delegated.map((r) => line(r, r.draft_made ? ` <span style="color:#94a3b8">· forward draft in Drafts</span>` : "")))}
  ${section("Deadlines spotted", deadlines.map((r) => line(r, ` <span style="color:#b91c1c">· ${esc(r.deadline ?? "")}</span>`)))}
  ${section("I wasn't sure about", unsure.map((r) => line(r, ` <span style="color:#94a3b8">· filed as ${r.label === "needs_me" ? "Needs Me" : r.label === "delegate" ? "Delegate" : r.label === "fyi" ? "FYI" : "Low"}</span>`)))}
  ${filed.length ? `<h3 style="margin:18px 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#64748b">Filed for you (${filed.length})</h3>${filedHtml}` : ""}
  <p style="margin:22px 0 0;color:#64748b;font-size:12px">Nothing was sent or deleted for you. If something was filed in the wrong place, move it back in Outlook and change your rules at <a href="${APP_URL}/docket/triage">${APP_URL.replace("https://", "")}/docket/triage</a>.</p>
</div>`;

  const r = await sendResend({ to: me.email, subject: `Inbox briefing: ${needsMe.length} waiting on you, ${filed.length} filed`, html });
  if (!r.ok) return { sent: false, reason: r.error ?? "send failed" };
  await db.from("docket_triage_settings").update({ last_briefing_at: now.toISOString() }).eq("staff_id", staffId);
  return { sent: true };
}
