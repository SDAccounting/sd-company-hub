"use client";

import { useState } from "react";

const MAX_LINK_CHARS = 6000;

/**
 * Opens Claude with the month-end review request, including this client's saved profile.
 * If the request is too long for a web link, it is copied to the clipboard instead and staff paste it.
 */
export function ReviewButton({ prompt, enabled }: { prompt: string; enabled: boolean }) {
  const [note, setNote] = useState<string | null>(null);

  if (!enabled) {
    return (
      <span title="Available once the month-end box is ticked on the tax remittance dashboard" className="cursor-not-allowed rounded-md bg-slate-200 px-3 py-1.5 text-sm font-medium text-slate-400">
        Run the monthly review in Claude →
      </span>
    );
  }

  async function open() {
    const link = "https://claude.ai/new?q=" + encodeURIComponent(prompt);
    if (link.length <= MAX_LINK_CHARS) {
      setNote(null);
      window.open(link, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
      setNote("Request copied. Paste it into the new Claude chat.");
    } catch {
      setNote("Couldn't copy automatically. Open the profile below, copy it, and paste it with the request.");
    }
    window.open("https://claude.ai/new", "_blank", "noopener,noreferrer");
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" onClick={open} className="rounded-md bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700">
        Run the monthly review in Claude →
      </button>
      {note && <span className="text-xs text-slate-500">{note}</span>}
    </span>
  );
}
