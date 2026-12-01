// Copies the proof-of-filing documents from the old remittance dashboard's
// storage into the Hub's private filing-proofs bucket, and points each
// remit_cells.filed_proof at the new copy. The originals are left in place.
//
//   node --env-file=.env.local scripts/migrate-proofs.mjs

import { createClient } from "@supabase/supabase-js";

const old = createClient(process.env.REMIT_SOURCE_URL, process.env.REMIT_SOURCE_SERVICE_KEY ?? process.env.REMIT_SOURCE_KEY, { auth: { persistSession: false } });
const hub = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: cells, error } = await hub.from("remit_cells").select("id, filed_proof").not("filed_proof", "is", null);
if (error) throw new Error(error.message);
console.log(`${cells.length} cells have a proof recorded`);

let copied = 0;
let skipped = 0;
const failed = [];
for (const c of cells) {
  const oldPath = c.filed_proof;
  if (oldPath.startsWith("legacy/")) {
    skipped++;
    continue;
  }
  const signed = await old.storage.from("filing-proofs").createSignedUrl(oldPath, 600);
  if (signed.error || !signed.data) {
    failed.push(`${oldPath}: ${signed.error?.message ?? "no link"}`);
    continue;
  }
  const res = await fetch(signed.data.signedUrl);
  if (!res.ok) {
    failed.push(`${oldPath}: download ${res.status}`);
    continue;
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  const newPath = `legacy/${oldPath}`;
  const up = await hub.storage.from("filing-proofs").upload(newPath, bytes, {
    contentType: res.headers.get("content-type") ?? "application/octet-stream",
    upsert: true,
  });
  if (up.error) {
    failed.push(`${oldPath}: upload ${up.error.message}`);
    continue;
  }
  const upd = await hub.from("remit_cells").update({ filed_proof: newPath }).eq("id", c.id);
  if (upd.error) {
    failed.push(`${oldPath}: update ${upd.error.message}`);
    continue;
  }
  copied++;
}
console.log(`Copied ${copied}, already done ${skipped}, failed ${failed.length}`);
for (const f of failed) console.log("  FAILED " + f);
