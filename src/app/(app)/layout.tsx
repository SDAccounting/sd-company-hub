import Link from "next/link";
import { redirect } from "next/navigation";
import { signOut } from "@/app/login/actions";
import { getStaffAccess, accessibleModules } from "@/lib/access";
import { SidebarShell } from "./sidebar-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const access = await getStaffAccess();

  // Deliberately renders here rather than redirecting to /login: the
  // proxy already sends genuinely signed-out visitors to /login, and if
  // this also redirected there for "signed in but no staff row yet", a
  // signed-in user with no staff record would bounce between the two
  // forever (login sees a session and sends them back to "/", this layout
  // sees no staff row and sends them back to login). Showing a page
  // breaks that loop.
  if (!access.staff) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 text-center">
          <h1 className="text-lg font-semibold text-slate-900">Account not set up yet</h1>
          <p className="mt-2 text-sm text-slate-500">
            You&apos;re signed in, but there&apos;s no staff record linked to
            this account yet. Ask an admin to add you, or run the staff seed
            script if you&apos;re setting this up.
          </p>
          <form action={signOut} className="mt-4">
            <button type="submit" className="text-sm text-slate-500 underline hover:text-slate-900">
              Sign out
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Handed-out temporary passwords must be replaced before anything else.
  // /auth/set-password lives outside this layout, so there's no redirect loop.
  if (access.mustChangePassword) redirect("/auth/set-password");

  const modules = accessibleModules(access);

  return (
    <SidebarShell
      sidebar={
        <>
            <div className="px-4 py-4">
              <span className="text-sm font-semibold text-slate-900">Company Hub</span>
            </div>
            <nav className="flex-1 space-y-0.5 px-2">
              <Link
                href="/"
                className="block rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                Home
              </Link>
              {modules.map((m) =>
                m.live ? (
                  <Link
                    key={m.key}
                    href={m.href}
                    className="block rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    {m.label}
                  </Link>
                ) : (
                  <div
                    key={m.key}
                    className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-slate-300"
                  >
                    <span>{m.label}</span>
                    <span className="text-xs">Soon</span>
                  </div>
                ),
              )}
            </nav>
            <div className="border-t border-slate-200 px-4 py-3 text-sm">
              <div className="truncate font-medium text-slate-900">{access.staff.full_name}</div>
              <span className="mt-1 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs uppercase tracking-wide text-slate-500">
                {access.staff.role}
              </span>
              <Link href="/auth/set-password" className="mt-2 block text-slate-500 hover:text-slate-900">
                Change password
              </Link>
              <form action={signOut} className="mt-1">
                <button type="submit" className="text-slate-500 hover:text-slate-900">
                  Sign out
                </button>
              </form>
            </div>
        </>
      }
    >
      {children}
    </SidebarShell>
  );
}
