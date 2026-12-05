import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
// 1. S+D itself as a pilot client on the Close Tracker
let { data: sd } = await db.from("clients").select("id").eq("legal_name", "1001058987 Ontario Limited").maybeSingle();
if (!sd) {
  const r = await db.from("clients").insert({ legal_name: "1001058987 Ontario Limited", display_name: "S+D Accounting (1001058987 Ontario Ltd)", status: "active", in_close_tracker: true, notes: "The firm's own books. Monthly close pilot." }).select("id").single();
  if (r.error) throw r.error; sd = r.data; console.log("created S+D client");
} else { await db.from("clients").update({ in_close_tracker: true }).eq("id", sd.id); console.log("S+D client exists; flagged"); }
// 2. Docket task for Lesley to review Galeforce loan-split rules
const { data: staff } = await db.from("staff").select("id, full_name");
const lesley = staff.find((s) => s.full_name.toLowerCase().startsWith("lesley")), brad = staff.find((s) => s.full_name.startsWith("Brad"));
const text = "Galeforce Masonry: the SOP gives two different loan-split rules (three-way: Shareholder Loan / Car Lease / Interest vs 50/50 Shareholder Loan / Car Lease). Review both and confirm which applies.";
const { data: ex } = await db.from("docket_tasks").select("id").eq("text", text).maybeSingle();
if (!ex) { const r = await db.from("docket_tasks").insert({ assignee_staff_id: lesley.id, created_by_staff_id: brad.id, text, bucket: "week", unseen: true, source: "typed" }); if (r.error) throw r.error; console.log("docket task added for", lesley.full_name); } else console.log("docket task exists");
