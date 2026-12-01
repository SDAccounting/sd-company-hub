import { NextResponse } from "next/server";
import { buildReminders, sendResend } from "@/lib/remit-reminders";

// Daily reminder emails to each person about their outstanding remittances.
// Vercel Cron calls this every weekday morning (see vercel.json) with the CRON_SECRET.
// Add ?force=1 to send regardless of the date, and &dry=1 to build without sending.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(request.url);
  const dry = url.searchParams.get("dry") === "1";

  const { date, scanned, emails } = await buildReminders(url.searchParams.get("force") === "1");
  const results = [];
  for (const e of emails) {
    const r = dry ? { ok: false } : await sendResend({ to: e.to, cc: e.cc, subject: e.subject, html: e.html });
    results.push({ to: e.to, subject: e.subject, items: e.items, sent: r.ok, error: "error" in r ? r.error : undefined });
  }
  return NextResponse.json({ ok: true, date, scanned, emails: results });
}
