import { NextResponse, type NextRequest } from "next/server";
import { getStaffAccess } from "@/lib/access";
import { APP_URL, completeSignIn } from "@/lib/microsoft";
import { scanInbox } from "@/lib/docket-inbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Microsoft sends the browser back here after the person approves access.
export async function GET(request: NextRequest) {
  const back = (flag: string) => NextResponse.redirect(new URL(`/docket?outlook=${flag}`, APP_URL));
  const url = new URL(request.url);

  if (url.searchParams.get("error")) return back("declined");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookie = request.cookies.get("ms_oauth_state")?.value ?? "";
  const [savedState, savedStaffId] = cookie.split(".");

  const access = await getStaffAccess();
  if (!access.staff || !code || !state || state !== savedState || access.staff.id !== savedStaffId) return back("failed");

  try {
    await completeSignIn(access.staff.id, code);
  } catch {
    return back("failed");
  }
  // First look at the inbox right away, so there's something to see.
  await scanInbox(access.staff.id, true);

  const res = back("connected");
  res.cookies.delete({ name: "ms_oauth_state", path: "/api/microsoft" });
  return res;
}
