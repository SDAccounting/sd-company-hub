import { createClient } from "@supabase/supabase-js";
import { readdirSync, statSync } from "node:fs";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data: clients, error } = await db.from("clients").select("id, display_name, status, sop_url, sop_content, in_close_tracker").order("display_name");
if (error) throw error;
console.log("hub clients", clients.length, "statuses", [...new Set(clients.map((c) => c.status))]);
const SP = process.argv[2];
const files = readdirSync(SP).filter((f) => f.endsWith(".txt")).map((f) => ({ f: f.replace(/\.txt$/, ""), size: statSync(SP + "/" + f).size }));
const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(inc|ltd|limited|corp|corporation|co|the|sop|personal|real|estate)\b/g, "").replace(/[^a-z0-9]+/g, " ").trim();
for (const c of clients.filter((c) => c.status === "active" || c.status == null)) {
  const n = norm(c.display_name);
  const hits = files.filter((x) => { const m = norm(x.f); return m && n && (m.includes(n) || n.includes(m) || m.split(" ")[0] === n.split(" ")[0] && m.split(" ")[1] === n.split(" ")[1]); });
  console.log(`${c.display_name} | tracker=${c.in_close_tracker} | sop_url=${c.sop_url ? "Y" : "-"} | notes=${c.sop_content ? "Y" : "-"} | files: ${hits.map((h) => `${h.f}(${h.size})`).join("; ") || "NONE"}`);
}
