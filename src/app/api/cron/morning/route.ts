import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { scanInbox } from "@/lib/docket-inbox";
import { scanForFiling } from "@/lib/docket-filing";
import { buildReminders, sendResend } from "@/lib/remit-reminders";
import { sendTriageBriefing } from "@/lib/docket-briefing";
import { sendTimesheetReminders } from "@/lib/timesheet-reminders";

// The weekday morning job: everyone's Docket inbox check, then the remittance
// reminder emails. Vercel only schedules in UTC, so vercel.json runs this at
// both 10:00 and 11:00 UTC and the job only acts when it's 6 o'clock in Toronto,
// which keeps it at 6am through daylight saving changes. (Vercel's free plan
// fires within the scheduled hour, so "6am" means 6:00 to 6:59.)
//
// ?force=1 skips the clock check, for testing.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const torontoHour = () =>
  Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", hour: "2-digit", hourCycle: "h23" }).format(new Date()));

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const force = new URL(request.url).searchParams.get("force") === "1";
  const hour = torontoHour();
  if (!force && hour !== 6) return NextResponse.json({ ok: true, skipped: true, torontoHour: hour });

  // 1. Docket inbox checks.
  const db = createAdminClient();
  const { data: people } = await db.from("docket_ms_connections").select("staff_id").returns<{ staff_id: string }[]>();
  // Everyone at once: one after another, five people took long enough to hit the 60 second limit and
  // whoever was last in line (sometimes the person with the most to sort) never got scanned.
  const scans = await Promise.all(
    (people ?? []).map(async (p) => {
      const r = await scanInbox(p.staff_id).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : "scan failed" }));
      await scanForFiling(p.staff_id, "new").catch(() => null);
      return { staffId: p.staff_id, ...r };
    }),
  );

  // 1b. Inbox triage briefing emails (only for people who switched them on).
  const briefings: { staffId: string; sent: boolean; reason?: string }[] = await Promise.all(
    (people ?? []).map(async (p) => ({ staffId: p.staff_id, ...(await sendTriageBriefing(p.staff_id).catch((e) => ({ sent: false, reason: e instanceof Error ? e.message : "failed" }))) })),
  );

  // 2. Remittance reminder emails.
  const reminders: { to: string; items: number; sent: boolean; error?: string }[] = [];
  try {
    const { emails } = await buildReminders(false);
    for (const e of emails) {
      const r = await sendResend({ to: e.to, cc: e.cc, subject: e.subject, html: e.html });
      reminders.push({ to: e.to, items: e.items, sent: r.ok, error: r.error });
    }
  } catch (e) {
    reminders.push({ to: "(all)", items: 0, sent: false, error: e instanceof Error ? e.message : "Couldn't build the reminders." });
  }

  // 3. Timesheet sign-off reminders (only acts on the Monday after a pay period ends).
  const timesheets = await sendTimesheetReminders(false).catch((e) => ({ ran: false, reason: e instanceof Error ? e.message : "failed", reminded: [] }));

  return NextResponse.json({ ok: true, torontoHour: hour, scans, briefings, reminders, timesheets });
}
