"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toggleChecklistItem } from "../close-tracker/actions";
import { claudeSkillLink } from "@/lib/close-schedule";

export interface DocketItem {
  id: string;
  title: string;
  role: "preparer" | "reviewer";
  due_date: string | null;
  how_to: string | null;
  claude_skill: string | null;
  closeId: string;
  clientId: string;
  clientName: string;
  claudeFolderUrl: string | null;
}

export function DocketRow({ item }: { item: DocketItem }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  let due = "";
  if (item.due_date) {
    const [y, m, d] = item.due_date.split("-").map(Number);
    due = new Date(y, m - 1, d).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  }

  return (
    <li className="flex items-start gap-3 py-2.5">
      <input
        type="checkbox"
        checked={false}
        disabled={pending}
        onChange={() => startTransition(async () => setError((await toggleChecklistItem(item.id, item.closeId, item.clientId, true)).error ?? null))}
        className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-slate-900"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-slate-900">
            <Link href={`/close-tracker/${item.clientId}`} className="font-medium hover:underline">
              {item.clientName}
            </Link>
            <span className="text-slate-400"> · </span>
            {item.title}
          </span>
          <span className="flex shrink-0 items-center gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 capitalize text-slate-500">{item.role}</span>
            {due && <span className="text-slate-500">Due {due}</span>}
          </span>
        </div>
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
        {(item.how_to || item.claude_skill) && (
          <div className="mt-1 space-y-0.5 text-xs text-slate-500">
            {item.how_to && <p className="whitespace-pre-wrap">{item.how_to}</p>}
            {item.claude_skill && (
              <p>
                <a
                  href={claudeSkillLink(item.claude_skill, item.clientName, item.claudeFolderUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-orange-600 hover:text-orange-700"
                >
                  Open in Claude: {item.claude_skill} →
                </a>
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
