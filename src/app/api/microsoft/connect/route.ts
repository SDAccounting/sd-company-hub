import { NextResponse } from "next/server";
import { getStaffAccess } from "@/lib/access";
import { APP_URL, authorizeUrl, signState } from "@/lib/microsoft";

export const dynamic = "force-dynamic";

// Starts "Connect Outlook": sends the signed-in person to Microsoft to approve
// read-only access to their own inbox.
export async function GET() {
  const access = await getStaffAccess();
  if (!access.staff) return NextResponse.redirect(new URL("/login", APP_URL));

  try {
    return NextResponse.redirect(authorizeUrl(signState(access.staff.id)));
  } catch {
    return NextResponse.redirect(new URL("/docket?outlook=notconfigured", APP_URL));
  }
}
