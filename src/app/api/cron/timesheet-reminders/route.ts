import { NextResponse } from "next/server";
import { sendTimesheetReminders } from "@/lib/timesheet-reminders";

// Manual trigger for the Monday timesheet sign-off reminders (the weekday morning job runs it too).
// ?dry=1 lists who would be reminded without sending; ?force=1 ignores the day-of-week check.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  const result = await sendTimesheetReminders({ force: url.searchParams.get("force") === "1", dry: url.searchParams.get("dry") === "1" });
  return NextResponse.json({ ok: true, ...result });
}
