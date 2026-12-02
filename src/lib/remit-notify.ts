import { createAdminClient } from "@/lib/supabase/admin";
import { REMIT_BY_KEY } from "@/lib/remit";

// The two workflow emails from the old remittance dashboard:
//  - review_done: a peer marked "Reviewed", so the preparer is clear to file.
//  - ready_for_approval: all the work is done, so the final approver is asked to sign off.
// Failures are swallowed: an email problem must never stop someone ticking a box.

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app";
const FROM_ADDR = "brad@sdaccounting.ca";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function actionPhrase(field: string, wePay: boolean, weFile: boolean) {
  if (field === "ye") return "send the file to the accountant, mark it filed, and post the YEJE";
  const type = REMIT_BY_KEY.get(field);
  const parts: string[] = [];
  if (weFile) parts.push("file");
  if (type?.canPay && wePay) parts.push("pay");
  parts.push("notify the client");
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts.join(" and ");
  return parts.slice(0, -1).join(", ") + ", and " + parts[parts.length - 1];
}

function wrap(heading: string, color: string, body: string) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F4F6F9;font-family:system-ui,-apple-system,sans-serif">
<div style="max-width:560px;margin:32px auto;padding:0 16px">
<div style="background:#1F4E79;border-radius:10px 10px 0 0;padding:20px 24px">
<div style="color:#fff;font-size:15px;font-weight:600;letter-spacing:-.02em">SD Accounting</div>
<div style="color:rgba(255,255,255,.5);font-size:11px;margin-top:2px;text-transform:uppercase;letter-spacing:.06em">Remittance Tracker</div>
</div>
<div style="background:#fff;border:1px solid #E2E8F0;border-top:none;border-radius:0 0 10px 10px;padding:24px">
<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:${color};margin-bottom:12px">${heading}</div>
<div style="font-size:14px;color:#1A2332;line-height:1.6">${body}</div>
<div style="text-align:center;margin-top:24px"><a href="${APP_URL}/tax-remittance" style="display:inline-block;background:#1F4E79;color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:11px 24px;border-radius:7px">Open the tracker &rarr;</a></div>
<p style="text-align:center;font-size:11px;color:#CBD5E1;margin:18px 0 0">SD Accounting &middot; Automated workflow notification</p>
</div></div></body></html>`;
}

export interface WorkflowEvent {
  event: "review_done" | "ready_for_approval";
  clientName: string;
  field: string;
  month: string;
  /** The preparer: the client's owner. */
  ownerId: string | null;
  /** Who just acted (the reviewer, for review_done). */
  actorId: string;
  wePay: boolean;
  weFile: boolean;
}

/** Returns true if an email went out. */
export async function sendWorkflowEmail(e: WorkflowEvent): Promise<boolean> {
  try {
    const key = process.env.RESEND_API_KEY;
    if (!key || !e.ownerId) return false;
    const db = createAdminClient();
    const { data: people } = await db.from("staff").select("id, full_name, email").returns<{ id: string; full_name: string; email: string }[]>();
    const byId = new Map((people ?? []).map((p) => [p.id, p]));
    const owner = byId.get(e.ownerId);
    const actor = byId.get(e.actorId);
    const label = REMIT_BY_KEY.get(e.field)?.label.replace(/ \(.*\)$/, "") ?? e.field;

    let to: string | undefined;
    let fromName: string;
    let replyTo: string | undefined;
    let subject: string;
    let html: string;

    if (e.event === "review_done") {
      if (e.actorId === e.ownerId) return false; // reviewing your own work notifies nobody
      to = owner?.email;
      fromName = actor?.full_name ?? "SD Accounting";
      replyTo = actor?.email;
      subject = `Review complete — ${e.clientName} ${label}`;
      html = wrap(
        "✅ Review complete",
        "#16A34A",
        `<p style="margin:0 0 12px"><strong>${esc(actor?.full_name ?? "Your reviewer")}</strong> has reviewed <strong>${esc(e.clientName)} &mdash; ${esc(label)} &mdash; ${e.month}</strong>.</p><p style="margin:0">You're clear to <strong>${actionPhrase(e.field, e.wePay, e.weFile)}</strong>.</p>`,
      );
    } else {
      const { data: partner } = await db.from("remit_partners").select("final_approver_staff_id").eq("staff_id", e.ownerId).maybeSingle<{ final_approver_staff_id: string | null }>();
      const approver = partner?.final_approver_staff_id ? byId.get(partner.final_approver_staff_id) : undefined;
      to = approver?.email;
      fromName = owner?.full_name ?? "SD Accounting";
      replyTo = owner?.email;
      subject = `Ready for final approval — ${e.clientName} ${label}`;
      html = wrap(
        "🟢 Ready for final approval",
        "#1F4E79",
        `<p style="margin:0 0 12px"><strong>${esc(owner?.full_name ?? "A team member")}</strong> has completed all work on <strong>${esc(e.clientName)} &mdash; ${esc(label)} &mdash; ${e.month}</strong>.</p><p style="margin:0">Please review it and mark <strong>Final Approval</strong> in the tracker when you're satisfied everything has been done correctly.</p>`,
      );
    }

    if (!to) return false;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: `${fromName} <${FROM_ADDR}>`,
        to: [to],
        reply_to: replyTo && replyTo.toLowerCase() !== FROM_ADDR ? replyTo : undefined,
        subject,
        html,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
