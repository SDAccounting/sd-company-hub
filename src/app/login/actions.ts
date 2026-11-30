"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function signIn(_prevState: unknown, formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/");

  if (!email || !password) {
    return { error: "Enter your email and password." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    return { error: "Email or password is incorrect." };
  }

  redirect(next.startsWith("/") ? next : "/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/**
 * "First time here, or forgot your password?" Emails an active staff member a
 * one-time link; clicking it signs them in and sends them to choose a password
 * (see /auth/callback). The answer never reveals whether an email is on file.
 */
export async function requestSetupLink(_prevState: unknown, formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) return { error: "Enter your work email." };

  const { data: staff } = await createAdminClient()
    .from("staff")
    .select("id")
    .eq("email", email)
    .eq("active", true)
    .maybeSingle();

  if (staff) {
    const h = await headers();
    const origin = h.get("origin") ?? `https://${h.get("host")}`;
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback` },
    });
    if (error) {
      return {
        error: /rate|limit|seconds/i.test(error.message)
          ? "Too many requests right now. Wait a few minutes and try again, or ask Brad."
          : "Couldn't send the link. Ask Brad for help.",
      };
    }
  }

  return {
    success:
      "If that email is set up in the Hub, a link is on its way. Open it on this same computer and you'll be asked to choose your password.",
  };
}
