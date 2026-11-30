"use client";

import { useActionState, useState } from "react";
import { requestSetupLink } from "./actions";

export function SetupLinkForm() {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(requestSetupLink, undefined);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 w-full text-center text-sm text-slate-500 underline hover:text-slate-900"
      >
        First time here, or forgot your password?
      </button>
    );
  }

  return (
    <form action={formAction} className="mt-5 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <p className="text-sm text-slate-600">
        Enter your work email and we&apos;ll send you a link to set up your password.
      </p>
      <input
        name="email"
        type="email"
        autoComplete="email"
        required
        placeholder="you@sdaccounting.ca"
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none"
      />
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state && "success" in state && state.success && <p className="text-sm text-emerald-700">{state.success}</p>}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {pending ? "Sending…" : "Email me a link"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-slate-500 hover:text-slate-900">
          Cancel
        </button>
      </div>
    </form>
  );
}
