import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getStaffAccess } from "@/lib/access";
import { authorizeUrl } from "@/lib/microsoft";

export const dynamic = "force-dynamic";

// Starts "Connect Outlook": sends the signed-in person to Microsoft to approve
// read-only access to their own inbox.
export async function GET() {
  const access = await getStaffAccess();
  if (!access.staff) return NextResponse.redirect(new URL("/login", process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app"));

  let url: string;
  const state = randomBytes(16).toString("hex");
  try {
    url = authorizeUrl(state);
  } catch {
    return NextResponse.redirect(new URL("/docket?outlook=notconfigured", process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app"));
  }
  const res = NextResponse.redirect(url);
  res.cookies.set("ms_oauth_state", `${state}.${access.staff.id}`, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/microsoft", maxAge: 600 });
  return res;
}
