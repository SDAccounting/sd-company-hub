"use client";

import { useActionState } from "react";
import { saveTriageSettings } from "./actions";

export interface TriageFormValues {
  enabled: boolean;
  vip_list: string;
  routing_rules: string;
  always_needs_me: string;
  always_low: string;
  voice: string;
  sign_off: string;
  reply_notes: string;
  make_drafts: boolean;
  archive_fyi_low: boolean;
  file_sent: boolean;
  briefing_email: boolean;
  label_prefix: string;
}

const box = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";

export function TriageForm({ v }: { v: TriageFormValues }) {
  const [state, formAction, pending] = useActionState(saveTriageSettings, undefined);
  return (
    <form action={formAction} className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      <label className="flex items-center gap-2 text-sm font-medium text-slate-900">
        <input type="checkbox" name="enabled" defaultChecked={v.enabled} /> Sort my inbox when it&apos;s checked
      </label>

      <label className="block text-xs text-slate-500">
        VIP list: clients, prospects and people whose email always comes first (names or addresses, one per line)
        <textarea name="vip_list" rows={3} defaultValue={v.vip_list} className={box} />
      </label>
      <label className="block text-xs text-slate-500">
        Routing rules: topic to person, one per line (e.g. &quot;Payroll questions - Maya&quot;). Use a teammate&apos;s name as it appears in the Hub.
        <textarea name="routing_rules" rows={3} defaultValue={v.routing_rules} className={box} />
      </label>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block text-xs text-slate-500">
          Always Needs Me (topics)
          <textarea name="always_needs_me" rows={2} defaultValue={v.always_needs_me} placeholder="pricing, complaints, new prospects, CRA notices" className={box} />
        </label>
        <label className="block text-xs text-slate-500">
          Always Low (senders or topics)
          <textarea name="always_low" rows={2} defaultValue={v.always_low} placeholder="vendor newsletters, webinar invites" className={box} />
        </label>
        <label className="block text-xs text-slate-500">
          Your email voice (3 to 5 words)
          <input name="voice" defaultValue={v.voice} className={box} />
        </label>
        <label className="block text-xs text-slate-500">
          Signature (added under every draft, you can use several lines)
          <textarea name="sign_off" rows={5} defaultValue={v.sign_off} placeholder="Thanks, Brad" className={box} />
        </label>
        <label className="block text-xs text-slate-500 md:col-span-2">
          How I answer common requests (optional, but it makes the drafts much better)
          <textarea
            name="reply_notes"
            rows={4}
            defaultValue={v.reply_notes}
            placeholder="Document requests: ask them to upload to their Dropbox folder. Pricing questions: offer a 15 minute call before quoting. CRA letters: ask for a PDF of the whole letter."
            className={box}
          />
        </label>
        <label className="block text-xs text-slate-500">
          Outlook label prefix
          <input name="label_prefix" defaultValue={v.label_prefix} className={box} />
        </label>
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-3 text-sm text-slate-800">
        <label className="flex items-start gap-2">
          <input type="checkbox" name="make_drafts" defaultChecked={v.make_drafts} className="mt-1" />
          <span>
            Save reply drafts (Needs Me) and forward drafts (Delegate) in my Outlook Drafts.
            <span className="block text-xs text-slate-500">Nothing is ever sent for you. Drafts are written from the email preview, so read each one before sending.</span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="archive_fyi_low" defaultChecked={v.archive_fyi_low} className="mt-1" />
          <span>
            File FYI and Low emails automatically.
            <span className="block text-xs text-slate-500">FYI goes to the folder you already use for that sender or client, otherwise Archive. Low always goes to Archive. Nothing goes to Deleted Items. Anything with a deadline, or that the sorter wasn&apos;t sure about, stays in the inbox. Turn on the briefing below so you can check what was filed.</span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="file_sent" defaultChecked={v.file_sent} className="mt-1" />
          <span>
            File Needs Me and Delegate emails after I send my reply or forward.
            <span className="block text-xs text-slate-500">Once a message of yours in the same conversation shows in Sent Items, the original is filed the same way (known sender or client folder, otherwise Archive). Emails you already moved yourself are left alone.</span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="briefing_email" defaultChecked={v.briefing_email} className="mt-1" />
          <span>
            Email me a briefing every weekday morning.
            <span className="block text-xs text-slate-500">What&apos;s still waiting on you, deadlines spotted, anything the sorter wasn&apos;t sure about, and everything filed for you since the last briefing, grouped by folder. Skipped on a quiet day.</span>
          </span>
        </label>
      </div>

      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
          {pending ? "Saving…" : "Save"}
        </button>
        {state?.error && <span className="text-xs text-red-600">{state.error}</span>}
        {state?.success && <span className="text-xs text-emerald-700">{state.success}</span>}
      </div>
    </form>
  );
}
