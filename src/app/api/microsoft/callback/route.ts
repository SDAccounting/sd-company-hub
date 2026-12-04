import { NextResponse, type NextRequest } from "next/server";
import { getStaffAccess } from "@/lib/access";
import { APP_URL, completeSignIn, verifyState } from "@/lib/microsoft";
import { scanInbox } from "@/lib/docket-inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Microsoft sends the browser back here after the person approves access.
// When something goes wrong, the reason (never a secret) is passed back so the
// Docket page can show it.
export async function GET(request: NextRequest) {
  const back = (flag: string, why?: string) => {
    const u = new URL("/docket", APP_URL);
    u.searchParams.set("outlook", flag);
    if (why) u.searchParams.set("why", why.slice(0, 220));
    return NextResponse.redirect(u);
  };
  const url = new URL(request.url);

  const msError = url.searchParams.get("error");
  if (msError) return back("declined", `${msError}: ${url.searchParams.get("error_description") ?? ""}`.split("\n")[0]);

  const code = url.searchParams.get("code");

  const access = await getStaffAccess();
  if (!access.staff) return back("failed", "You weren't signed in to the Hub when Microsoft sent you back.");
  if (!code) return back("failed", "Microsoft didn't send a sign-in code.");
  const stateProblem = verifyState(url.searchParams.get("state"), access.staff.id);
  if (stateProblem) return back("failed", stateProblem);

  try {
    await completeSignIn(access.staff.id, code);
  } catch (e) {
    return back("failed", e instanceof Error ? e.message : "Unknown error while finishing the sign-in.");
  }
  // First look at the inbox right away, so there's something to see.
  await scanInbox(access.staff.id, true);

  return back("connected");
}
