import Link from "next/link";

const TABS = [
  { href: "/cleanup-ops", label: "Tracker", adminOnly: false, earnerToo: true },
  { href: "/cleanup-ops/finance", label: "Finance", adminOnly: true, earnerToo: false },
  { href: "/cleanup-ops/commission", label: "Commission", adminOnly: true, earnerToo: true },
  { href: "/cleanup-ops/intake", label: "Intake", adminOnly: true, earnerToo: false },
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
  if (tabs.length < 2) return null;
  return (
    <div className="mb-4 flex gap-1 border-b border-slate-200">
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
          {t.label}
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
