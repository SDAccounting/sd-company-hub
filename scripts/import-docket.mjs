// One-time copy of the old Docket artifacts' tasks into the Hub's docket_tasks.
// The artifacts' data was saved to .docket-export/ (gitignored) first.
//
//   node --env-file=.env.local scripts/import-docket.mjs           (dry run)
//   node --env-file=.env.local scripts/import-docket.mjs --commit
//
// Sources: each person's own Docket (the live boards), plus the tasks that exist
// only in Team Docket (meeting tasks assigned by Brad and the newer email tasks).
// Team Docket's copies of the individual boards (migratedFrom) are skipped as duplicates.

import { createClient } from "@supabase/supabase-js";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const COMMIT = process.argv.includes("--commit");
const ROOT = ".docket-export";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: staff } = await db.from("staff").select("id, full_name");
const idOf = (name) => {
  const hit = staff.find((s) => s.full_name === name) ?? staff.find((s) => s.full_name.toLowerCase().split(" ")[0] === name.toLowerCase());
  if (!hit) throw new Error(`No staff named ${name}`);
  return hit.id;
};
const PEOPLE = { brad: idOf("Brad Kernohan"), janice: idOf("Janice"), lesley: idOf("Lesley"), joanne: idOf("Joanne") };

const load = (dir) =>
  readdirSync(join(ROOT, dir, "tasks"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => ({ id: f.replace(/\.json$/, ""), ...JSON.parse(readFileSync(join(ROOT, dir, "tasks", f), "utf8")) }));

const rows = [];
const seen = new Set();
const skipped = { junk: 0, duplicate: 0, migratedCopy: 0 };

function add(src, who, t, extra = {}) {
  const text = String(t.text ?? "").trim();
  if (!text || /^test( brad)?$/i.test(text)) return void skipped.junk++;
  const key = `${PEOPLE[who]}|${text.toLowerCase()}`;
  if (seen.has(key)) return void skipped.duplicate++;
  seen.add(key);
  rows.push({
    legacy_id: `${src}:${t.id}`,
    assignee_staff_id: PEOPLE[who],
    created_by_staff_id: extra.createdBy ?? null,
    text,
    bucket: ["today", "week", "future"].includes(t.bucket) ? t.bucket : "week",
    done: !!t.done,
    done_at: t.done ? t.updatedAt ?? t.createdAt ?? null : null,
    kind: t.kind || "✓",
    source: t.source === "meeting" ? "meeting" : t.source === "email" ? "email" : "typed",
    from_email: t.fromEmail ?? null,
    web_link: t.webLink ?? t.fathomUrl ?? null,
    unseen: !!extra.unseen,
    created_at: t.createdAt ?? new Date().toISOString(),
  });
}

// Each person's own Docket is the live board.
for (const who of ["brad", "janice", "lesley", "joanne"]) for (const t of load(who)) add(who, who, t);

// Team Docket: only what isn't a copy of the individual boards.
for (const t of load("team")) {
  if (t.migratedFrom) { skipped.migratedCopy++; continue; }
  const who = t.assignee;
  if (!PEOPLE[who]) continue;
  add("team", who, t, {
    createdBy: t.addedByPerson && PEOPLE[t.addedByPerson] ? PEOPLE[t.addedByPerson] : null,
    unseen: t.source === "meeting" && t.unseen === true && !t.done,
  });
}

const by = {};
for (const r of rows) {
  const name = staff.find((s) => s.id === r.assignee_staff_id).full_name;
  by[name] = by[name] ?? { open: 0, done: 0 };
  r.done ? by[name].done++ : by[name].open++;
}
console.log("Tasks to import:", rows.length, JSON.stringify(by));
console.log("Skipped:", JSON.stringify(skipped));

if (COMMIT) {
  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await db.from("docket_tasks").upsert(rows.slice(i, i + 100), { onConflict: "legacy_id" });
    if (error) throw new Error(error.message);
  }
  console.log("Done.");
} else {
  console.log("Dry run only. Re-run with --commit (after migration 0030 is run).");
}
