import { createAdminClient } from "@/lib/supabase/admin";
import { addDaysISO, mondayOf, todayISO } from "@/lib/timesheet";
import { sendResend } from "@/lib/remit-reminders";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app";
/** Weekly sign-off starts with the week of this Monday; earlier weeks are never chased. */
const FIRST_WEEK = "2026-11-30";
const MAX_WEEKS_BACK = 4;
const BRAD = "brad@sdaccounting.ca";

const fmt = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
const weekLabel = (monday: string) => `${fmt(monday)} to ${fmt(addDaysISO(monday, 6))}`;

export interface TimesheetReminderResult {
  ran: boolean;
  reason?: string;
  weeks?: string[];
  unsigned: { name: string; email: string; weeks: string[]; sent?: boolean; error?: string }[];
}

/** Every finished week (Monday dates) that still needs a sign-off, oldest first. */
export function weeksToChase(today: string): string[] {
  const lastMonday = addDaysISO(mondayOf(new Date(`${today}T00:00:00Z`)), -7);
  const weeks: string[] = [];
  for (let i = 0; i < MAX_WEEKS_BACK; i++) {
    const m = addDaysISO(lastMonday, -7 * i);
    if (m >= FIRST_WEEK) weeks.unshift(m);
  }
  return weeks;
}

function emailHtml(first: string, weeks: string[]): string {
  const list = weeks.map((w) => `<li style="margin:0 0 4px"><strong>${weekLabel(w)}</strong></li>`).join("");
  const plural = weeks.length > 1;
  return `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:0;background:#F4F6F9;font-family:system-ui,-apple-system,sans-serif">
<div style="max-width:560px;margin:32px auto;padding:0 16px"><div style="background:#fff;border:1px solid #E2E8F0;border-radius:10px;padding:24px">
<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#B45309;margin-bottom:12px">Timesheet sign-off</div>
<div style="font-size:14px;color:#1A2332;line-height:1.6">
<p style="margin:0 0 12px">Hi ${first},</p>
<p style="margin:0 0 8px">${plural ? "These weeks haven't" : "Last week hasn't"} been signed off on your timesheet yet:</p>
<ul style="margin:0 0 12px;padding-left:20px">${list}</ul>
<p style="margin:0 0 8px">It takes about a minute:</p>
<ol style="margin:0 0 12px;padding-left:20px">
<li>Open your timesheet and go to the week.</li>
<li>Check the hours and notes are right.</li>
<li>Tick the box at the bottom and press <em>Sign off and lock</em>.</li>
</ol>
<p style="margin:0 0 12px">Once you sign, that week is locked. If you spot a mistake afterward, let Brad know and he'll fix it.</p>
<p style="margin:0">Thanks,<br>Brad</p>
</div>
<div style="text-align:center;margin-top:20px"><a href="${APP_URL}/timesheet?week=${weeks[0]}" style="display:inline-block;background:#1F4E79;color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:11px 24px;border-radius:7px">Open my timesheet &rarr;</a></div>
</div></div></body></html>`;
}

/**
 * Every Monday: emails each active staff member whose finished weeks aren't signed off, and sends
 * Brad one summary of who is outstanding. Staff logins outside the firm domain (test accounts) are skipped.
 * `dry` builds the list without sending anything.
 */
export async function sendTimesheetReminders(opts: { force?: boolean; dry?: boolean } = {}): Promise<TimesheetReminderResult> {
  const today = todayISO();
  const isMonday = new Date(`${today}T00:00:00Z`).getUTCDay() === 1;
  if (!opts.force && !isMonday) return { ran: false, reason: "Not a Monday.", unsigned: [] };

  const weeks = weeksToChase(today);
  if (weeks.length === 0) return { ran: false, reason: "No finished weeks to sign off yet.", unsigned: [] };

  const db = createAdminClient();
  const [{ data: staff }, { data: signoffs }] = await Promise.all([
    db.from("staff").select("id, full_name, email").eq("active", true).order("full_name").returns<{ id: string; full_name: string; email: string }[]>(),
    db
      .from("timesheet_signoffs")
      .select("staff_id, period_start, period_end")
      .lte("period_start", addDaysISO(weeks[weeks.length - 1], 6))
      .gte("period_end", weeks[0])
      .returns<{ staff_id: string; period_start: string; period_end: string }[]>(),
  ]);

  // A week counts as signed if any sign-off (a single week, or an older two-week period) covers all of it.
  const covered = (staffId: string, monday: string) =>
    (signoffs ?? []).some((s) => s.staff_id === staffId && s.period_start <= monday && s.period_end >= addDaysISO(monday, 6));

  const unsigned: TimesheetReminderResult["unsigned"] = [];
  for (const p of staff ?? []) {
    if (!p.email.toLowerCase().endsWith("@sdaccounting.ca")) continue;
    const missing = weeks.filter((w) => !covered(p.id, w));
    if (missing.length === 0) continue;
    const row: TimesheetReminderResult["unsigned"][number] = { name: p.full_name, email: p.email, weeks: missing };
    if (!opts.dry) {
      const r = await sendResend({
        to: p.email,
        subject: missing.length > 1 ? "Timesheet sign-off needed for last week and earlier" : `Timesheet sign-off needed: week of ${weekLabel(missing[0])}`,
        html: emailHtml(p.full_name.split(" ")[0], missing),
      });
      row.sent = r.ok;
      row.error = r.error;
    }
    unsigned.push(row);
  }

  if (!opts.dry) {
    const lines = unsigned.length
      ? unsigned.map((u) => `<li style="margin:0 0 4px"><strong>${u.name}</strong>: ${u.weeks.map(weekLabel).join("; ")}</li>`).join("")
      : "";
    await sendResend({
      to: BRAD,
      subject: unsigned.length ? `Timesheets not signed off: ${unsigned.length} ${unsigned.length === 1 ? "person" : "people"}` : "Timesheets: everyone has signed off",
      html: `<div style="font-family:system-ui,-apple-system,sans-serif;font-size:14px;color:#1A2332;line-height:1.6">${
        unsigned.length ? `<p>These people haven't signed off and were sent a reminder:</p><ul style="padding-left:20px">${lines}</ul>` : "<p>Everyone has signed off their finished weeks.</p>"
      }<p><a href="${APP_URL}/settings/timesheet-locks">Open sign-offs</a></p></div>`,
    });
  }
  return { ran: true, weeks, unsigned };
}
