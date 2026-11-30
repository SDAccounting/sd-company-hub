import Link from "next/link";

const TABS = [
  { href: "/cleanup-ops", label: "Checklists", staffLabel: "My work", adminOnly: false, earnerToo: true },
  { href: "/cleanup-ops/priorities", label: "Priorities", staffLabel: "My priorities", adminOnly: false, earnerToo: true },
  { href: "/cleanup-ops/hours", label: "Hours", staffLabel: "My hours", adminOnly: false, earnerToo: true },
  { href: "/cleanup-ops/pricing", label: "Pricing", staffLabel: "Pricing", adminOnly: true, earnerToo: false },
  { href: "/cleanup-ops/history", label: "History", staffLabel: "History", adminOnly: true, earnerToo: false },
  { href: "/cleanup-ops/finance", label: "Finance", staffLabel: "Finance", adminOnly: true, earnerToo: false },
  { href: "/cleanup-ops/commission", label: "Commission", staffLabel: "My commission", adminOnly: true, earnerToo: true },
  { href: "/cleanup-ops/intake", label: "Intake", staffLabel: "Intake", adminOnly: true, earnerToo: false },
  { href: "/cleanup-ops/settings", label: "Settings", staffLabel: "Settings", adminOnly: true, earnerToo: false },
];

export function CleanupNav({
  active,
  isAdmin,
  isEarner = false,
  intakeCount = 0,
}: {
  active: string;
  isAdmin: boolean;
  isEarner?: boolean;
  intakeCount?: number;
}) {
  const tabs = TABS.filter((t) => isAdmin || !t.adminOnly || (isEarner && t.earnerToo));
  return (
    <div className="mb-4 flex flex-wrap gap-1 border-b border-slate-200">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={`border-b-2 px-3 py-2 text-sm font-medium transition ${
            active === t.href
              ? "border-slate-900 text-slate-900"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          {isAdmin ? t.label : t.staffLabel}
          {t.href === "/cleanup-ops/intake" && intakeCount > 0 && (
            <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
              {intakeCount}
            </span>
          )}
        </Link>
      ))}
    </div>
  );
}
