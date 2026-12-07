import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { scanInbox } from "@/lib/docket-inbox";
import { scanForFiling } from "@/lib/docket-filing";

// Every weekday morning: check each connected person's inbox for emails that
// are waiting on them. Vercel Cron calls this with the CRON_SECRET (vercel.json).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const db = createAdminClient();
  const { data: people } = await db.from("docket_ms_connections").select("staff_id").returns<{ staff_id: string }[]>();

  const results: { staffId: string; ok: boolean; added: number; checked: number; error?: string }[] = [];
  for (const p of people ?? []) {
    const r = await scanInbox(p.staff_id);
    results.push({ staffId: p.staff_id, ...r });
    await scanForFiling(p.staff_id, "new").catch(() => null);
  }
  return NextResponse.json({ ok: true, scanned: results.length, results });
}
