import { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO, payPeriodFor, todayISO } from "@/lib/timesheet";
import { payAnchor } from "@/lib/pay-anchor";
import { sendResend } from "@/lib/remit-reminders";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app";

const fmt = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export interface TimesheetReminderResult {
  ran: boolean;
  reason?: string;
  period?: { start: string; end: string };
  reminded: { to: string; sent: boolean; error?: string }[];
}

/**
 * Pay-week Monday: the Monday right after a 14-day pay period ends. Emails every active staff
 * member who hasn't signed off that period, and copies Brad. Does nothing on any other day.
 * Staff accounts outside the firm domain (test logins) are skipped.
 */
export async function sendTimesheetReminders(force = false): Promise<TimesheetReminderResult> {
  const db = createAdminClient();
  const today = todayISO();
  const period = payPeriodFor(addDaysISO(today, -1), await payAnchor(db));
  const isPayWeekMonday = addDaysISO(period.end, 1) === today;
  if (!force && !isPayWeekMonday) return { ran: false, reason: "Not the Monday after a pay period ends.", reminded: [] };

  const [{ data: staff }, { data: signed }] = await Promise.all([
    db.from("staff").select("id, full_name, email").eq("active", true).returns<{ id: string; full_name: string; email: string }[]>(),
    db.from("timesheet_signoffs").select("staff_id").eq("period_start", period.start).returns<{ staff_id: string }[]>(),
  ]);
  const signedIds = new Set((signed ?? []).map((s) => s.staff_id));
  const missing = (staff ?? []).filter((s) => !signedIds.has(s.id) && s.email.toLowerCase().endsWith("@sdaccounting.ca"));

  const reminded: TimesheetReminderResult["reminded"] = [];
  for (const p of missing) {
    const first = p.full_name.split(" ")[0];
    const html = `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:0;background:#F4F6F9;font-family:system-ui,-apple-system,sans-serif">
<div style="max-width:560px;margin:32px auto;padding:0 16px"><div style="background:#fff;border:1px solid #E2E8F0;border-radius:10px;padding:24px">
<div style="font-size:15px;font-weight:600;color:#1A2332;margin-bottom:12px">Please approve your timesheet</div>
<div style="font-size:14px;color:#1A2332;line-height:1.6">
<p style="margin:0 0 12px">Hi ${first},</p>
<p style="margin:0 0 12px">Your timesheet for the pay period ${fmt(period.start)} to ${fmt(period.end)} hasn't been checked off and approved yet. Payroll can't be finalized until it is.</p>
<p style="margin:0 0 12px">Please open your timesheet, make sure the hours are right, and sign off at the bottom of the page.</p>
</div>
<div style="text-align:center;margin-top:20px"><a href="${APP_URL}/timesheet" style="display:inline-block;background:#1F4E79;color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:11px 24px;border-radius:7px">Open my timesheet &rarr;</a></div>
</div></div></body></html>`;
    const r = await sendResend({
      to: p.email,
      cc: p.email.toLowerCase() === "brad@sdaccounting.ca" ? undefined : ["brad@sdaccounting.ca"],
      subject: `Please approve your timesheet (${fmt(period.start)} to ${fmt(period.end)})`,
      html,
    });
    reminded.push({ to: p.email, sent: r.ok, error: r.error });
  }
  return { ran: true, period, reminded };
}
