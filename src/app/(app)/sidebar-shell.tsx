"use client";

import { useEffect, useState, type ReactNode } from "react";

const KEY = "hub-sidebar-collapsed";

/** The app frame: a side menu that can be tucked away (remembered per browser) to give pages the full width. */
export function SidebarShell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    // Read the saved choice after load so the server and first client render match.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(localStorage.getItem(KEY) === "1");
  }, []);

  const set = (next: boolean) => {
    setCollapsed(next);
    localStorage.setItem(KEY, next ? "1" : "0");
  };

  return (
    <div className="flex min-h-screen bg-slate-50">
      {!collapsed && (
        <aside className="relative flex w-56 flex-none flex-col border-r border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => set(true)}
            title="Hide the menu"
            aria-label="Hide the menu"
            className="absolute right-2 top-3 rounded-md px-1.5 py-0.5 text-sm text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            «
          </button>
          {sidebar}
        </aside>
      )}
      {collapsed && (
        <button
          type="button"
          onClick={() => set(false)}
          title="Show the menu"
          aria-label="Show the menu"
          className="fixed left-2 top-3 z-30 rounded-md border border-slate-200 bg-white px-2 py-1 text-sm text-slate-500 shadow-sm hover:text-slate-900"
        >
          ☰
        </button>
      )}
      <main className={`min-w-0 flex-1 px-8 py-8 ${collapsed ? "pl-14" : ""}`}>{children}</main>
    </div>
  );
}
