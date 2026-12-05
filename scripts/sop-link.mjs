// Fill clients.sop_url with the SharePoint link to each client's filled-in SOP workbook.
//   node --env-file=.env.local scripts/sop-link.mjs [--commit]
import { createClient } from "@supabase/supabase-js";
const COMMIT = process.argv.includes("--commit");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const BASE = "https://sdaccounting.sharepoint.com/sites/SDAccounting/Shared Documents/Company/SOP/Clients/";
// Hub display_name -> SOP file (filled-in ones only; blank template copies are NOT linked)
const MAP = {
  "CDI Demolition": "CDI Demolition - SOP.xlsm",
  "VuePoint IDS Inc.": "VuePoint IDS Inc. - SOP.xlsm",
  "GrowthPod": "GrowthPod - SOP.xlsm",
  "Galeforce Masonry": "Galeforce Masonry - SOP.xlsm",
  "Jeff Robson": "Jeff Robson - SOP.xlsm",
  "DTF Transfers": "DTF Transfers - SOP.xlsm",
  "Rocklinc Investment Partners": "Rocklinc Investment Partners - SOP.xlsm",
  "Hamilton Fire Control": "Hamilton Fire Control - SOP.xlsm",
  "Ruth Victor & Associates": "Ruth Victor - SOP.xlsx",
  "Morosin Controls Inc. - 1389684": "Morosin Controls Inc. - SOP.xlsm",
  "Action Airsoft Club Inc.": "Action Airsoft Club Inc. - SOP.xlsm",
  "SK Refrigeration": "SK Refrigeration - SOP.xlsm",
  "Green Heat Purification - 2491249": "Green Heat Purification - SOP.xlsm",
  "JDS HVAC": "JDS HVAC - SOP.xlsm",
  "GV Canada": "GV Canada - SOP.xlsm",
  "Vince Ippolito Insurance & Financial": "Vince Ippolito Insurance & Financial - SOP.xlsm",
  "Anchor Construction Inc.": "Anchor Construction - SOP.xlsm",
  "Joe Apps": "Joe Apps - SOP.xlsm",
  "Ian McSporran": "Ian McSporran - SOP.xlsm",
};
const { data: clients } = await db.from("clients").select("id, display_name, sop_url");
for (const [name, file] of Object.entries(MAP)) {
  const c = clients.find((x) => x.display_name === name);
  if (!c) { console.log("NOT FOUND in Hub:", name); continue; }
  if (c.sop_url) { console.log("keep existing:", name, "->", c.sop_url); continue; }
  const url = BASE + encodeURIComponent(file).replace(/%2F/g, "/");
  console.log(COMMIT ? "set" : "would set", name);
  if (COMMIT) { const { error } = await db.from("clients").update({ sop_url: url }).eq("id", c.id); if (error) console.log("  ERR", error.message); }
}
