// Creates a Hub login + staff record in one step, with a temporary password the
// person must replace on first sign-in. Handy for test accounts and for anyone
// who needs access before the self-serve "first time here" email link is set up.
//
//   node --env-file=.env.local scripts/add-staff-account.mjs "Full Name" email@example.com staff [--cleanup]
//
//   role      admin | manager | staff
//   --cleanup also grants access to the Cleanup Ops module
//
// The temporary password is appended to a private file in your Windows user
// folder (not the project, not OneDrive, never git) and is NOT printed here.

import { createClient } from "@supabase/supabase-js";
import { randomInt } from "node:crypto";
import { appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const withCleanup = process.argv.includes("--cleanup");
const [fullName, rawEmail, role = "staff"] = args;

if (!fullName || !rawEmail || !["admin", "manager", "staff"].includes(role)) {
  console.error('Usage: node --env-file=.env.local scripts/add-staff-account.mjs "Full Name" email staff|manager|admin [--cleanup]');
  process.exit(1);
}
const email = rawEmail.trim().toLowerCase();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key || key === "not-set-yet") {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const pick = (n) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const password = `${pick(4)}-${pick(4)}-${pick(4)}`;

const { data: existing } = await db.from("staff").select("id").eq("email", email).maybeSingle();
if (existing) {
  console.error(`${email} already has a staff record. Nothing changed.`);
  process.exit(1);
}

const { data: created, error: createError } = await db.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { full_name: fullName, must_change_password: true },
});
if (createError || !created.user) {
  console.error(`Couldn't create the login: ${createError?.message ?? "unknown error"}`);
  process.exit(1);
}

const { data: staff, error: staffError } = await db
  .from("staff")
  .insert({ auth_user_id: created.user.id, full_name: fullName, email, role })
  .select("id")
  .single();
if (staffError) {
  await db.auth.admin.deleteUser(created.user.id);
  console.error(`Couldn't create the staff record (login rolled back): ${staffError.message}`);
  process.exit(1);
}

if (withCleanup) {
  const { error } = await db.from("module_access").insert({ staff_id: staff.id, module_key: "cleanup_ops" });
  if (error) console.error(`Account created, but granting Cleanup Ops failed: ${error.message}`);
}

const file = join(homedir(), "staff-temp-passwords.txt");
appendFileSync(file, `${fullName}\t${email}\t${password}\r\n`);

console.log(`Created ${fullName} <${email}> as ${role}${withCleanup ? " with Cleanup Ops access" : ""}.`);
console.log(`Temporary password saved to: ${file}`);
