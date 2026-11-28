// Gives every active staff member who has NEVER signed in a unique temporary
// password, and flags the account so the Hub makes them choose their own on
// first sign-in. People who have already signed in are skipped, so re-running
// this can't overwrite anyone's real password.
//
//   node --env-file=.env.local scripts/set-staff-passwords.mjs            (dry run)
//   node --env-file=.env.local scripts/set-staff-passwords.mjs --commit   (do it)
//
// The passwords are written to a private file in your Windows user folder
// (not the project, not OneDrive, never git) and are NOT printed here.
// Delete that file once you've handed the passwords out.

import { createClient } from "@supabase/supabase-js";
import { randomInt } from "node:crypto";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const COMMIT = process.argv.includes("--commit");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key || key === "not-set-yet") {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

// No look-alike characters (0/O, 1/l/I) so it's easy to read out or retype.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function tempPassword() {
  const pick = (n) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${pick(4)}-${pick(4)}-${pick(4)}`;
}

const { data: staff, error } = await db
  .from("staff")
  .select("full_name, email, active, auth_user_id")
  .eq("active", true)
  .order("full_name");
if (error) throw new Error(error.message);

const { data: list, error: listError } = await db.auth.admin.listUsers({ perPage: 200 });
if (listError) throw new Error(listError.message);
const users = new Map(list.users.map((u) => [u.id, u]));

const lines = [];
console.log(COMMIT ? "== REAL RUN ==" : "== DRY RUN (nothing changed) ==");
for (const s of staff) {
  const user = users.get(s.auth_user_id);
  if (!user) {
    console.log(`SKIP  ${s.full_name}: no login account found`);
    continue;
  }
  if (user.last_sign_in_at) {
    console.log(`SKIP  ${s.full_name}: has already signed in`);
    continue;
  }
  const password = tempPassword();
  if (COMMIT) {
    const { error: updateError } = await db.auth.admin.updateUserById(user.id, {
      password,
      user_metadata: { ...(user.user_metadata ?? {}), must_change_password: true },
    });
    if (updateError) {
      console.log(`FAIL  ${s.full_name}: ${updateError.message}`);
      continue;
    }
  }
  console.log(`${COMMIT ? "SET " : "WOULD SET"}  ${s.full_name} <${s.email}>`);
  lines.push(`${s.full_name}\t${s.email}\t${password}`);
}

if (COMMIT && lines.length > 0) {
  const file = join(homedir(), "staff-temp-passwords.txt");
  const header = [
    "Company Hub temporary passwords",
    "Site: https://sd-company-hub.vercel.app",
    "Each person must choose their own password on first sign-in.",
    "Hand these out privately, then DELETE THIS FILE.",
    "",
    "Name\tEmail\tTemporary password",
  ];
  writeFileSync(file, [...header, ...lines, ""].join("\r\n"), { mode: 0o600 });
  console.log(`\nPasswords saved to: ${file}`);
}
