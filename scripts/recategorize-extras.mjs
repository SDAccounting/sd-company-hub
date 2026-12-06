// Moves standing tasks that are sitting in "Additional Items" into the proper close category,
// by what the task says. Dry run by default; pass --commit to save. Prints what stays put.
//   node --env-file=.env.local scripts/recategorize-extras.mjs [--commit]
import { createClient } from "@supabase/supabase-js";
const COMMIT = process.argv.includes("--commit");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// First matching rule wins.
const RULES = [
  ["Payroll", /payroll|PD7A|source deduction|pay stub|net pay|paycheque|\bEHT\b|WSIB|\bETD\b|\bT4s?\b|Global Benefits|employee expense|bi-weekly|weekly payroll/i],
  ["Tax & Filings", /\bHST\b|\bQST\b|corporate tax|instal?lment|CRA review|netfile|sales tax amounts|remind client of corporate/i],
  ["Intake", /(get|pull|download|log ?in(to)?|scan|convert|import|export|restore|create).*(statement|docuclipper|feeds?\b|e-transfer list|activity report|backup)|statements? (from|and)|email client for monthly paperwork|email .* for missing statements|confirm .*uploaded the docuclipper|get month-end activity report/i],
  ["Wrap-up", /send .*(financial|report|reports)|email monthly p&l|save and send|update keeper tasks|ready for pickup/i],
  ["Final Review", /p&l review|verify .*balances|check homeline loc balance|review .*(scotia savings|activity)/i],
  ["Account Reconciliation", /reconcil|clearing|zero-?out|tie[ -]|update excel/i],
  ["Transaction Review", /match|post |posting|code |split|enter |record |classify|publish|create .*deposit|apply |adjust|track |add feed|review .*(e-transfer|payments)|pay vendors|copy prior|convert|move excess/i],
];

const { data: rows } = await db.from("client_close_extra_tasks").select("id, title, phase").eq("active", true).eq("phase", "Additional Items");
const plan = new Map();
const stay = [];
for (const r of rows) {
  const hit = RULES.find(([, re]) => re.test(r.title));
  if (!hit) { stay.push(r.title); continue; }
  plan.set(hit[0], [...(plan.get(hit[0]) ?? []), r]);
}
for (const [cat, list] of plan) {
  console.log(`\n== ${cat} (${list.length})`);
  for (const r of list.slice(0, 6)) console.log("   ", r.title.slice(0, 90));
  if (COMMIT) {
    const { error } = await db.from("client_close_extra_tasks").update({ phase: cat }).in("id", list.map((r) => r.id));
    if (error) console.log("ERR", cat, error.message);
  }
}
console.log(`\n${COMMIT ? "moved" : "would move"} ${[...plan.values()].reduce((n, l) => n + l.length, 0)} of ${rows.length}; staying in Additional Items: ${stay.length}`);
for (const t of stay) console.log("  -", t.slice(0, 100));
