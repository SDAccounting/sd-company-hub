import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getStaffAccess } from "@/lib/access";
import { LABEL_NAME, type Label, type TriageItem } from "@/lib/docket-triage";
import { TriageForm, type TriageFormValues } from "./triage-form";
import { BacklogButton } from "./backlog-button";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEFAULTS: TriageFormValues = {
  enabled: false, vip_list: "", routing_rules: "", always_needs_me: "", always_low: "",
  voice: "warm, direct, brief", sign_off: "", reply_notes: "", make_drafts: true, archive_fyi_low: false, file_sent: false, briefing_email: false, label_prefix: "AI/",
};

interface Run { id: string; run_at: string; checked: number; counts: Record<Label, number>; items: TriageItem[]; notes: string | null }

export default async function TriagePage() {
  const access = await getStaffAccess();
  if (!access.staff) return null;
  const supabase = await createClient();
  const [{ data: s }, { data: runs }] = await Promise.all([
    supabase.from("docket_triage_settings").select("*").eq("staff_id", access.staff.id).maybeSingle<TriageFormValues>(),
    supabase.from("docket_triage_runs").select("id, run_at, checked, counts, items, notes").eq("staff_id", access.staff.id).order("run_at", { ascending: false }).limit(5).returns<Run[]>(),
  ]);
  const last = runs?.[0];
  const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });
  const labels: Label[] = ["needs_me", "delegate", "fyi", "low"];

  return (
    <div className="max-w-3xl">
      <Link href="/docket" className="text-xs text-slate-500 hover:text-slate-800">← Docket</Link>
      <h1 className="mt-1 text-lg font-semibold text-slate-900">Inbox triage</h1>
      <p className="mt-1 text-sm text-slate-500">
        When your Outlook is checked, each new email is labelled <b>Needs Me</b>, <b>Delegate</b>, <b>FYI</b> or <b>Low</b> (an Outlook category you can filter by).
        Needs Me emails still appear as Docket cards. Drafts are saved for you to review and send. Nothing is sent or deleted.
      </p>

      <div className="mt-4"><TriageForm v={{ ...DEFAULTS, ...(s ?? {}) }} /></div>

      <BacklogButton enabled={!!s?.enabled} />

      <h2 className="mt-8 text-sm font-semibold text-slate-900">Last summary</h2>
      {!last ? (
        <p className="mt-2 text-sm text-slate-400">Nothing sorted yet. Turn it on, save, then press Check inbox now on the Docket.</p>
      ) : (
        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">
            {when(last.run_at)} · {last.checked} emails ·{" "}
            {labels.map((l) => `${LABEL_NAME[l]} ${last.counts?.[l] ?? 0}`).join(" · ")}
          </p>
          {last.notes && <p className="mt-2 whitespace-pre-line text-xs text-orange-700">{last.notes}</p>}
          {labels.map((l) => {
            const rows = (last.items ?? []).filter((i) => i.label === l && (l === "needs_me" || l === "delegate" || i.deadline || i.unsure));
            if (rows.length === 0) return null;
            return (
              <div key={l} className="mt-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{LABEL_NAME[l]}{l === "fyi" || l === "low" ? " (deadline or unsure)" : ""}</h3>
                <ul className="mt-1 space-y-1 text-sm text-slate-800">
                  {rows.map((r, k) => (
                    <li key={k}>
                      {r.link ? <a href={r.link} target="_blank" rel="noreferrer" className="font-medium text-emerald-800 hover:underline">{r.from}</a> : <b>{r.from}</b>}
                      {": "}{r.line || r.subject}
                      {r.delegate && <span className="text-slate-500"> → {r.delegate}</span>}
                      {r.deadline && <span className="text-red-700"> · deadline: {r.deadline}</span>}
                      {r.unsure && <span className="text-slate-400"> · not sure</span>}
                      {r.draft === "reply" && <span className="text-slate-400"> · reply draft saved</span>}
                      {r.draft === "forward" && <span className="text-slate-400"> · forward draft saved</span>}
                      {r.draft === "failed" && <span className="text-red-600"> · draft failed</span>}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
