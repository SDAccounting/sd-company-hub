// One-off import of the "2026 Monthly Client Hours Master" (QBO time report,
// Jan 1 - Nov 30 2026) into time_entries.
//
//   node scripts/import-hours-2026.mjs <entries.json>           # dry run
//   node scripts/import-hours-2026.mjs <entries.json> --apply   # write
//
// entries.json = flattened report rows: {client, cat, name, hours, note, date}.
// Decisions (agreed with Brad):
//  - categories mapped down to the Hub's list; original category kept as a
//    "[Original]" prefix on the note
//  - internal S&D time / vacation / stat holiday -> no client
//  - unknown clients created as archived; unknown staff created as past
//    employees (active=false, no login)
//  - AFTER running: Janice's imported "[Cleanup]" rows for Jul 13 - Nov 29 were deleted
//    because the Hub's own cleanup logs already cover that work (see git log)
//  - Hub is authoritative from 2026-11-30; Hub entries already present for
//    Jul 13 - Nov 29 (Janice's cleanup hours) are not duplicated
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const file = process.argv[2];
const APPLY = process.argv.includes("--apply");
if (!file) throw new Error("usage: node scripts/import-hours-2026.mjs <entries.json> [--apply]");

const env = Object.fromEntries(
  fs.readFileSync(".env.local", "utf8").split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const CUTOFF = "2026-11-30"; // Excel rows on/after this date are skipped (Hub is live)

const STAFF = {
  "Erica Greeley": "Erica", "Sue Coffell": "Sue", "Joanne Robinson": "Joanne",
  "Lesley Hollingshead": "Lesley", "Janice Campbell": "Janice",
  "Brad Kernohan": "Brad Kernohan", "Julie-Anne Hutchison": "Julie-Anne",
};
const PAST_STAFF = ["Mark Zane", "Adaobi Agbaim", "Sheryl Bender"];

const INTERNAL = new Set(["S&D", "S&D:Vacation", "S&D -Statuatory Holiday", "S&D:Bookkeeping", "S&D - Vacation"]);

// Excel client name -> Hub display_name
const CLIENT = {
  "VIDPro": "VidPro", "Harb Family Plumbing": "Harb Plumbing", "Haber & Assoc.": "Catherine Haber",
  "Nutri-Lawn": "NutriLawn", "Still Dynamics - Oakville": "Still Dynamics Classical Osteopathy",
  "Foundation for Medical": "Foundations for Medical Practice & Education",
  "Leather & Sewing Supply": "Leather & Sewing Supply Depot Ltd.", "Contra": "Contra Agency",
  "Beyond Pottery Inc.": "Beyond Pottery", "JDS HVAC Solutions Inc.": "JDS HVAC",
  "DTF Wholesale": "DTF Transfers", "Anchor Construction Inc": "Anchor Construction Inc.",
  "VuePoint IDS": "VuePoint IDS Inc.", "Galeforce Masonary": "Galeforce Masonry",
  "JL Custom Stone": "Jl Custom Stone & Landscape Inc.", "Ian Bright Reality": "Ian Bright Realty",
  "Christmas Decor": "Christmas Decor/NiteTime Decor", "Nite Time Decor": "Christmas Decor/NiteTime Decor",
  "Ian McSporran Real Estate Corporation": "Ian McSporran", "Morosin Controls Inc.": "Morosin Controls Inc. - 1389684",
  "Chris Mitchell": "Chris Mitchell - Roofing", "Green Heat Purification": "Green Heat Purification - 2491249",
  "Harb Family Design Gallery": "Harb's Family Design Gallery", "GV Canada Inc.": "GV Canada",
  "A Joseph Mechanical": "A J Mechanical", "AgencyX Inc.": "Agency X Inc",
  "Harvey Martin Property Development Corp.": "Harvey Martin Property Development",
  "TMTFS": "TMTFS Consulting", "Bazco Precision": "Bazco Precision -", "Maxx Power Systems": "Maxx Power",
  "TLC Drains Plus": "TLC Drain Plus", "Cimentec Engineering Ltd": "Cimentec", "Jeffrey D. Robson": "Jeff Robson",
  "Wish Electric Limited": "Wish Electric", "Paul's Auto 2021": "Paul's Auto",
  "Forbes Landscaping & Maintenance Inc.": "Forbes Landscaping", "Bild Developments": "Bild Developments Inc.",
  "Love Energy Consultants Inc": "Love Energy Consultant", "Abbey Irrigation": "Abbey Irigation",
  "Flip Page Publishing Ltd": "Flip Page Publishing Ltd.", "RC Labelle Enterprises Inc": "RC Labelle Enterprises",
  "Donnell Financial Services Limited": "Donnell Financial Services", "Donnell Financial Services 2020": "Donnell Financial Services",
  "Trillium Municipal Supply Inc.": "Trillium Municipal Supplies", "Complete Consulting Services": "Complete Consulting",
  "SC Carpentry": "SC Cabinetry", "Hidden Valley Landscapes Inc.": "Hidden Valley Landscapes",
  "Z2K Business": "Z2K Business Solutions Inc", "Fancy Pants Family Boutique": "Fancy Pants Family Boutique Inc",
  "1000270859 Ontario Corp (OOH Labs)": "1000270859 Ontario Corp - Ooh Labs",
  "Parklane Investments, Inc.": "Parklane Investments Inc.",
};

// Excel category -> Hub category
const CAT = {
  "Accounts Payable": "Bookkeeping", "Accounts Receivable": "Bookkeeping", "Bank Reconciliations": "Month-end reconciliation",
  "Cleanup": "Cleanup", "Payroll": "Payroll",
  "Government": "Tax Returns - HST, ETD, WSIB, EHT", "Government Remittances": "Tax Returns - HST, ETD, WSIB, EHT",
  "Taxes General": "Tax Returns - HST, ETD, WSIB, EHT", "Government Audit/Proposal": "Ad-hoc / client request",
  "File Review": "Monthly Review", "Client Communication": "Ad-hoc / client request",
  "Client Meetings": "Ad-hoc / client request", "Memos/E-Mails": "Ad-hoc / client request", "Travel Time": "Ad-hoc / client request",
  "Clients Office": "Bookkeeping", "MRPEasy": "Bookkeeping", "Accounting Fees": "Bookkeeping", "Data Entry": "Bookkeeping",
  "Year End Preparation": "Year End Review", "Client Set-up": "Onboarding",
  "Overhead:Vacation Time": "Vacation",
  // everything else -> Admin (Administrative*, Notes, Overhead*, Cleaning, ...)
};
const catFor = (c) => (c === "No item assigned" ? null : CAT[c] ?? "Admin");

const entries = JSON.parse(fs.readFileSync(file, "utf8"));
const { data: staffRows } = await sb.from("staff").select("id, full_name");
const { data: clientRows } = await sb.from("clients").select("id, display_name");
const { data: catRows } = await sb.from("timesheet_categories").select("id, name");
const staffByName = new Map(staffRows.map((s) => [s.full_name, s.id]));
const clientByName = new Map(clientRows.map((c) => [c.display_name, c.id]));
const catByName = new Map(catRows.map((c) => [c.name, c.id]));

// Hub entries already in place (dedupe), multiset keyed staff|date|hours
const { data: hubRows } = await sb.from("time_entries").select("staff_id, entry_date, hours")
  .gte("entry_date", "2026-01-01").lt("entry_date", CUTOFF).eq("is_sample", false);
const hubKeys = new Map();
for (const r of hubRows ?? []) {
  const k = `${r.staff_id}|${r.entry_date}|${Number(r.hours)}`;
  hubKeys.set(k, (hubKeys.get(k) ?? 0) + 1);
}

// --- plan -----------------------------------------------------------------
const wantedClients = new Set();
const unknownCats = new Set();
const skipped = { cutoff: 0, zero: 0, dup: 0 };
const todo = [];
for (const e of entries) {
  if (e.date >= CUTOFF) { skipped.cutoff++; continue; }
  if (!(e.hours > 0)) { skipped.zero++; continue; }
  const staffName = STAFF[e.name] ?? e.name;
  const internal = INTERNAL.has(e.client);
  const hubClient = internal ? null : CLIENT[e.client] ?? e.client;
  if (hubClient && !clientByName.has(hubClient)) wantedClients.add(hubClient);
  const catName = catFor(e.cat);
  if (catName && !catByName.has(catName)) unknownCats.add(catName);
  todo.push({ e, staffName, hubClient, catName });
}
const pastToCreate = PAST_STAFF.filter((n) => !staffByName.has(n));

console.log("entries in file:", entries.length, "| skipped:", JSON.stringify(skipped));
console.log("past staff to create:", pastToCreate.join(", ") || "none");
console.log("archived clients to create (" + wantedClients.size + "):", [...wantedClients].join("; "));
if (unknownCats.size) throw new Error("missing Hub categories: " + [...unknownCats].join(", "));
for (const t of todo) if (!staffByName.has(t.staffName) && !PAST_STAFF.includes(t.staffName)) throw new Error("unknown staff " + t.staffName);

if (!APPLY) {
  const byStaff = {};
  for (const t of todo) byStaff[t.staffName] = (byStaff[t.staffName] ?? 0) + t.e.hours;
  console.log("hours to import by staff (before dedupe):", JSON.stringify(byStaff));
  console.log("DRY RUN - nothing written");
  process.exit(0);
}

// --- apply ----------------------------------------------------------------
for (const n of pastToCreate) {
  const email = n.toLowerCase().replace(/[^a-z]+/g, ".") + "@past-employee.invalid";
  const { data, error } = await sb.from("staff").insert({ full_name: n, email, role: "staff", active: false }).select("id").single();
  if (error) throw error;
  staffByName.set(n, data.id);
}
if (wantedClients.size) {
  const { data, error } = await sb.from("clients")
    .insert([...wantedClients].map((n) => ({ display_name: n, legal_name: n, status: "archived" })))
    .select("id, display_name");
  if (error) throw error;
  for (const c of data) clientByName.set(c.display_name, c.id);
}

const rows = [];
for (const t of todo) {
  const staff_id = staffByName.get(t.staffName);
  const k = `${staff_id}|${t.e.date}|${t.e.hours}`;
  if ((hubKeys.get(k) ?? 0) > 0) { hubKeys.set(k, hubKeys.get(k) - 1); skipped.dup++; continue; }
  const stat = t.e.cat === "Overhead:Statuatory Holiday" ? "Stat holiday - " : "";
  const note = `[${t.e.cat}] ${stat}${t.e.note}`.trim().slice(0, 2000);
  rows.push({
    staff_id,
    client_id: t.hubClient ? clientByName.get(t.hubClient) : null,
    category_id: t.catName ? catByName.get(t.catName) : null,
    entry_date: t.e.date,
    hours: t.e.hours,
    note,
  });
}
console.log("duplicates skipped (already in Hub):", skipped.dup, "| inserting:", rows.length);

const ids = [];
for (let i = 0; i < rows.length; i += 500) {
  const { data, error } = await sb.from("time_entries").insert(rows.slice(i, i + 500)).select("id");
  if (error) { console.error("batch failed at", i, error); break; }
  ids.push(...data.map((r) => r.id));
  console.log("inserted", ids.length, "/", rows.length);
}
fs.mkdirSync("exports", { recursive: true });
const manifest = path.join("exports", "hours-import-2026-manifest.json");
fs.writeFileSync(manifest, JSON.stringify({ importedAt: new Date().toISOString(), ids }));
console.log("manifest written:", manifest);
