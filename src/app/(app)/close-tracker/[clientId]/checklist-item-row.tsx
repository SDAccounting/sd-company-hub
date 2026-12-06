"use client";

import { useTransition } from "react";
import { toggleChecklistItem } from "../actions";
import { claudeSkillLink } from "@/lib/close-schedule";
import type { CloseChecklistItem } from "@/lib/types";

function dueLabel(due: string | null, done: boolean) {
  if (!due) return null;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const overdue = !done && due < todayStr;
  const [y, m, d] = due.split("-").map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
  return { text, overdue };
}

export function ChecklistItemRow({
  item,
  closeId,
  clientId,
  context,
  assignee,
  emails = [],
}: {
  assignee?: string | null;
  emails?: { id: string; subject: string; fromName: string; webLink: string | null }[];
  item: CloseChecklistItem;
  closeId: string;
  clientId: string;
  context?: string;
}) {
  const [pending, startTransition] = useTransition();
  const due = dueLabel(item.due_date, item.is_done);

  return (
    <li className="flex items-start gap-3 py-2.5">
      <input
        type="checkbox"
        checked={item.is_done}
        disabled={pending}
        onChange={(e) => {
          const checked = e.target.checked;
          startTransition(() => toggleChecklistItem(item.id, closeId, clientId, checked));
        }}
        className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-slate-900"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <span className={`text-sm ${item.is_done ? "text-slate-400 line-through" : "text-slate-900"}`}>
            {item.title}
          </span>
          <span className="flex shrink-0 items-center gap-2 text-xs">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-500">
              <span className="capitalize">{item.role}</span>
              {assignee ? ` · ${assignee}` : ""}
            </span>
            {due && (
              <span className={due.overdue ? "font-medium text-red-600" : "text-slate-400"}>Due {due.text}</span>
            )}
          </span>
        </div>
        {emails.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
            {emails.map((e) =>
              e.webLink ? (
                <a key={e.id} href={e.webLink} target="_blank" rel="noopener noreferrer" className="text-emerald-700 underline" title={e.fromName}>
                  ✉ {e.subject}
                </a>
              ) : (
                <span key={e.id} className="text-slate-500">
                  ✉ {e.subject}
                </span>
              ),
            )}
          </p>
        )}
        {(item.how_to || item.claude_skill) && !item.is_done && (
          <div className="mt-1 space-y-0.5 text-xs text-slate-500">
            {item.how_to && <p className="whitespace-pre-wrap">{item.how_to}</p>}
            {item.claude_skill && (
              <p>
                <a
                  href={claudeSkillLink(item.claude_skill, context)}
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
