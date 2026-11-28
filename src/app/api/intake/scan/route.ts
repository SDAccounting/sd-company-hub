import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Ignition intake ingest (same contract as the old Cleanup Ops app).
 *
 * Accepted proposals are PUSHED here and wait in cleanup_intake_queue for an
 * admin to confirm the year split and the tax carve-out. Nothing reaches the
 * tracker automatically on purpose: a proposal can bundle cleanup with a
 * monthly retainer, span several cleanup years, and carries no field for the
 * tax-return carve-out.
 *
 * Auth: the x-intake-secret header must match INTAKE_SECRET. This path is
 * public in the proxy (the caller is a scheduled job, not a signed-in person),
 * so that secret is the only gate.
 *
 * Body: { "proposals": [ { slug, reference_number, name, client_name,
 *         client_slug, accepted_at, total_value, currency } ] }
 */

const CLEANUP_PATTERNS: { re: RegExp; why: string }[] = [
  { re: /clean\s?-?up/i, why: "name says cleanup" },
  { re: /catch\s?-?up/i, why: "name says catch-up" },
  { re: /recreation/i, why: "name says year-end recreation" },
  { re: /\barrears\b/i, why: "name mentions arrears" },
  { re: /back\s?(work|years|filing)/i, why: "name mentions back work" },
  { re: /\b(19|20)\d{2}\s*[-–to]+\s*(19|20)\d{2}\b/i, why: "name spans multiple years" },
];

interface IncomingProposal {
  slug: string;
  reference_number?: string | null;
  name: string;
  client_name: string;
  client_slug?: string | null;
  accepted_at?: string | null;
  total_value?: number | null;
  currency?: string | null;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const stripCorp = (s: string) => norm(s.replace(/\b(inc|ltd|corp|incorporated|limited)\b\.?/gi, ""));

function secretMatches(provided: string | null, expected: string | undefined) {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  if (!secretMatches(request.headers.get("x-intake-secret"), process.env.INTAKE_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let body: { proposals?: IncomingProposal[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const proposals = body.proposals ?? [];
  if (!Array.isArray(proposals) || proposals.length === 0) {
    return NextResponse.json({ error: "no proposals in body" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { data: clients } = await supabase
    .from("clients")
    .select("id, display_name, legal_name, ignition_client_slug")
    .returns<{ id: string; display_name: string; legal_name: string; ignition_client_slug: string | null }[]>();

  function matchClient(p: IncomingProposal): string | null {
    const list = clients ?? [];
    if (p.client_slug) {
      const bySlug = list.find((c) => c.ignition_client_slug === p.client_slug);
      if (bySlug) return bySlug.id;
    }
    const exact = list.find((c) => norm(c.display_name) === norm(p.client_name) || norm(c.legal_name) === norm(p.client_name));
    if (exact) return exact.id;
    const trimmed = stripCorp(p.client_name);
    if (!trimmed) return null;
    const loose = list.filter((c) => stripCorp(c.display_name).startsWith(trimmed) || stripCorp(c.legal_name).startsWith(trimmed));
    return loose.length === 1 ? loose[0].id : null;
  }

  const queued: string[] = [];
  const skipped: { slug: string; reason: string }[] = [];

  for (const p of proposals) {
    if (!p?.slug || !p?.name || !p?.client_name) {
      skipped.push({ slug: p?.slug ?? "unknown", reason: "missing required fields" });
      continue;
    }

    const hits = CLEANUP_PATTERNS.filter((c) => c.re.test(`${p.name} ${p.client_name}`)).map((c) => c.why);
    if (hits.length === 0) {
      skipped.push({ slug: p.slug, reason: "does not look like a cleanup" });
      continue;
    }

    const { error } = await supabase.from("cleanup_intake_queue").upsert(
      {
        ignition_proposal_slug: p.slug,
        ignition_proposal_ref: p.reference_number ?? null,
        proposal_name: p.name,
        client_name: p.client_name,
        ignition_client_slug: p.client_slug ?? null,
        accepted_at: p.accepted_at ?? null,
        total_value: p.total_value ?? null,
        currency: p.currency ?? "CAD",
        match_reason: hits.join("; "),
        matched_client_id: matchClient(p),
        raw: p as unknown as Record<string, unknown>,
      },
      { onConflict: "ignition_proposal_slug", ignoreDuplicates: true },
    );

    if (error) skipped.push({ slug: p.slug, reason: error.message });
    else queued.push(p.slug);
  }

  return NextResponse.json({
    queued: queued.length,
    skipped,
    note: "Queued proposals wait for confirmation in Cleanup Ops under Intake.",
  });
}

export async function GET() {
  return NextResponse.json({ ok: true, usage: "POST proposals with an x-intake-secret header. See route source." });
}
