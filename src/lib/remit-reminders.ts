import { createAdminClient } from "@/lib/supabase/admin";
import { MONTHS, MONTH_FULL, REMIT_BY_TAX, monthEndApplies } from "@/lib/remit";

// Builds each person's daily remittance reminder (ported from the standalone dashboard).

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app";
const CC_EMAIL = "brad@sdaccounting.ca";
const FROM = "SD Accounting <brad@sdaccounting.ca>";

const RF = ["etd", "etd_10", "etd_b", "hst", "hst_inst", "pst", "wsib", "eht", "qpp", "corp"];
const JANUARY = ["t4", "t4a", "t5", "t5018"];
const TYPE_ORDER = ["etd", "etd_10", "etd_b", "hst", "hst_inst", "pst", "wsib", "eht", "qpp", "corp", "ye_not_sent", "ye_sent_not_filed", "t4", "t4a", "t5", "t5018"];
const LBL: Record<string, string> = {
  hst: "HST", hst_inst: "HST Installments", pst: "PST / QST", wsib: "WSIB", etd: "ETD (15th)", etd_10: "ETD (10th)", etd_b: "ETD (25th)",
  eht: "EHT", qpp: "QPP", corp: "Corp Installments", ye_not_sent: "Year-End — Not Sent",
  ye_sent_not_filed: "Year-End — Sent, Not Filed", t4: "T4", t4a: "T4A", t5: "T5", t5018: "T5018",
};

interface Cell {
  client_id: string; year: number; month: string; field_type: string;
  filed_date: string | null; paid_date: string | null; notified_date: string | null;
  reviewed_staff_id: string | null; auto_cleared: boolean; client_hold: boolean; nil_confirmed: boolean;
}
interface Entry { name: string; month: string | null }
type Bucket = Map<string, { label: string; entries: Entry[] }>;
interface PersonBuckets { dueSoon: Bucket; overdue: Bucket; monthEnd: string[] }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Today's date in Toronto, as a plain local date (time of day is irrelevant). */
function torontoToday(): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return new Date(get("year"), get("month") - 1, get("day"), 12);
}

function isLastBusinessDay(d: Date) {
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  while (last.getDay() === 0 || last.getDay() === 6) last.setDate(last.getDate() - 1);
  return d.getDate() === last.getDate();
}

const isApproved = (c: Cell | undefined) => !!c && (!!c.reviewed_staff_id || c.auto_cleared);

function isOutstanding(cell: Cell | undefined, weFile: boolean): boolean {
  if (!cell) return true;
  if (cell.nil_confirmed) return !cell.notified_date || !isApproved(cell);
  const filedOk = !weFile || !!cell.filed_date;
  return !(filedOk && cell.notified_date && isApproved(cell));
}

function typeBlock(label: string, entries: Entry[]) {
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const showPeriod = sorted.some((e) => e.month);
  const th = "padding:6px 14px;text-align:left;font-size:10px;font-weight:600;text-transform:uppercase;color:#94A3B8;border-bottom:1px solid #E2E8F0";
  const rows = sorted
    .map(
      (e) =>
        `<tr><td style="padding:7px 14px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#1A2332;font-weight:500">${esc(e.name)}</td>${
          showPeriod ? `<td style="padding:7px 14px;border-bottom:1px solid #E2E8F0;font-size:12px;color:#94A3B8">${e.month ?? "&mdash;"}</td>` : ""
        }</tr>`,
    )
    .join("");
  return `<div style="margin-bottom:14px"><div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px">${label}</div><table style="width:100%;border-collapse:collapse;border:1px solid #E2E8F0;border-radius:6px;overflow:hidden"><thead><tr style="background:#F8FAFC"><th style="${th}">Client</th>${showPeriod ? `<th style="${th};width:22%">Period</th>` : ""}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function section(bucket: Bucket, color: string, heading: string) {
  if (bucket.size === 0) return "";
  const blocks = TYPE_ORDER.filter((t) => bucket.has(t)).map((t) => typeBlock(bucket.get(t)!.label, bucket.get(t)!.entries)).join("");
  return `<div style="margin-bottom:26px"><div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:${color};margin-bottom:10px">${heading}</div>${blocks}</div>`;
}

function monthEndSection(list: string[], closeMonth: string, closeYear: number, tabMonth: string) {
  if (list.length === 0) return "";
  const rows = [...new Set(list)]
    .sort((a, b) => a.localeCompare(b))
    .map((n) => `<tr><td style="padding:7px 14px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#1A2332;font-weight:500">${esc(n)}</td></tr>`)
    .join("");
  return `<div style="margin-bottom:26px"><div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#7C3AED;margin-bottom:6px">&#128203; Month-End Close Outstanding &mdash; ${MONTH_FULL[closeMonth]} ${closeYear}</div><div style="font-size:12px;color:#64748B;margin:0 0 10px;line-height:1.5">These clients' <strong>${MONTH_FULL[closeMonth]}</strong> books aren't marked closed yet. Open the <strong>${tabMonth}</strong> tab and tick off each one's month-end.</div><table style="width:100%;border-collapse:collapse;border:1px solid #E2E8F0;border-radius:6px;overflow:hidden"><thead><tr style="background:#F8FAFC"><th style="padding:6px 14px;text-align:left;font-size:10px;font-weight:600;text-transform:uppercase;color:#94A3B8;border-bottom:1px solid #E2E8F0">Client</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

const count = (b: Bucket) => [...b.values()].reduce((n, v) => n + v.entries.length, 0);

function buildEmail(first: string, p: PersonBuckets, closeMonth: string, closeYear: number, tabMonth: string) {
  const total = count(p.dueSoon) + count(p.overdue);
  const clients = new Set([...p.dueSoon.values(), ...p.overdue.values()].flatMap((v) => v.entries.map((e) => e.name)));
  const meN = new Set(p.monthEnd).size;
  const intro = total > 0
    ? `You have <strong>${total} outstanding item${total !== 1 ? "s" : ""}</strong> across <strong>${clients.size} client${clients.size !== 1 ? "s" : ""}</strong>${meN ? `, plus <strong>${meN} month-end close${meN !== 1 ? "s" : ""}</strong> to finish` : ""}:`
    : `You have <strong>${meN} month-end close${meN !== 1 ? "s" : ""}</strong> to finish:`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#F4F6F9;font-family:system-ui,-apple-system,sans-serif">
<div style="max-width:620px;margin:32px auto;padding:0 16px">
<div style="background:#1F4E79;border-radius:10px 10px 0 0;padding:20px 24px">
<div style="color:#fff;font-size:15px;font-weight:600;letter-spacing:-.02em">SD Accounting</div>
<div style="color:rgba(255,255,255,.5);font-size:11px;margin-top:2px;text-transform:uppercase;letter-spacing:.06em">Remittance Tracker</div>
</div>
<div style="background:#fff;border:1px solid #E2E8F0;border-top:none;border-radius:0 0 10px 10px;padding:24px 24px 20px">
<p style="margin:0 0 6px;font-size:15px;font-weight:600;color:#1A2332">Hi ${esc(first)},</p>
<p style="margin:0 0 22px;font-size:13px;color:#64748B;line-height:1.5">${intro}</p>
${section(p.overdue, "#EF4444", "&#9888;&#65039; Overdue")}
${section(p.dueSoon, "#F59E0B", "&#9200; Due This Month")}
${monthEndSection(p.monthEnd, closeMonth, closeYear, tabMonth)}
<div style="text-align:center;margin-top:22px"><a href="${APP_URL}/tax-remittance" style="display:inline-block;background:#1F4E79;color:#fff;text-decoration:none;font-size:13px;font-weight:600;padding:11px 24px;border-radius:7px">Open the tracker &rarr;</a></div>
<p style="text-align:center;font-size:11px;color:#CBD5E1;margin:18px 0 0">SD Accounting &middot; Automated reminder &middot; Do not reply to this email</p>
</div></div></body></html>`;
}

export interface ReminderEmail {
  staffId: string;
  to: string;
  name: string;
  subject: string;
  html: string;
  items: number;
  cc: string[] | undefined;
}

export const REMINDER_FROM = FROM;

export async function buildReminders(force: boolean): Promise<{ date: string; scanned: string[]; emails: ReminderEmail[] }> {
  const today = torontoToday();
  const mi = today.getMonth();
  const year = today.getFullYear();
  const daysLeft = new Date(year, mi + 1, 0).getDate() - today.getDate();

  // This month (once it's close to month-end) plus the previous three.
  const checkMonths: { month: string; idx: number; overdue: boolean }[] = [];
  if (force || daysLeft <= 5) checkMonths.push({ month: MONTHS[mi], idx: mi, overdue: false });
  for (let i = 1; i <= 3; i++) {
    const idx = (mi - i + 12) % 12;
    checkMonths.push({ month: MONTHS[idx], idx, overdue: true });
  }

  const db = createAdminClient();
  const [{ data: clients }, { data: taxRows }, { data: cellRows }, { data: staff }] = await Promise.all([
    db.from("clients").select("id, display_name, remit_owner_staff_id, month_end_freq, month_end_anchor, month_end_annual_month").eq("status", "active").returns<{ id: string; display_name: string; remit_owner_staff_id: string | null; month_end_freq: "none" | "monthly" | "quarterly" | "annual"; month_end_anchor: number; month_end_annual_month: string | null }[]>(),
    db.from("client_tax_accounts").select("client_id, tax_type, filing_months, we_file").returns<{ client_id: string; tax_type: string; filing_months: string[] | null; we_file: boolean }[]>(),
    db.from("remit_cells")
      .select("client_id, year, month, field_type, filed_date, paid_date, notified_date, reviewed_staff_id, auto_cleared, client_hold, nil_confirmed")
      .in("year", [year - 1, year])
      .returns<Cell[]>(),
    db.from("staff").select("id, full_name, email, active").eq("active", true).returns<{ id: string; full_name: string; email: string; active: boolean }[]>(),
  ]);

  const schedule = new Map<string, Map<string, { months: string[]; weFile: boolean }>>();
  for (const t of taxRows ?? []) {
    const type = REMIT_BY_TAX.get(t.tax_type);
    if (!type || !t.filing_months?.length) continue;
    const m = schedule.get(t.client_id) ?? new Map();
    m.set(type.key, { months: t.filing_months, weFile: t.we_file });
    schedule.set(t.client_id, m);
  }

  const cellMap = new Map<string, Cell>();
  for (const c of cellRows ?? []) cellMap.set(`${c.client_id}|${c.year}|${c.month}|${c.field_type}`, c);
  // Months that wrap into the previous year (e.g. December seen from January) live in that year.
  const cellFor = (clientId: string, month: string, idx: number, field: string) =>
    cellMap.get(`${clientId}|${idx > mi ? year - 1 : year}|${month}|${field}`);

  const brad = (staff ?? []).find((s) => s.email.toLowerCase() === CC_EMAIL);
  const staffById = new Map((staff ?? []).map((s) => [s.id, s]));
  const people = new Map<string, PersonBuckets>();
  const bucketsFor = (id: string) => {
    let p = people.get(id);
    if (!p) people.set(id, (p = { dueSoon: new Map(), overdue: new Map(), monthEnd: [] }));
    return p;
  };
  const add = (b: Bucket, key: string, entry: Entry) => {
    if (!b.has(key)) b.set(key, { label: LBL[key], entries: [] });
    b.get(key)!.entries.push(entry);
  };

  const meActive = force || today.getDate() > 20;
  const closeIdx = (mi - 1 + 12) % 12;
  const closeMonth = MONTHS[closeIdx];
  const closeYear = mi === 0 ? year - 1 : year;
  const tabMonth = MONTHS[mi];

  for (const client of clients ?? []) {
    if (meActive && monthEndApplies({ freq: client.month_end_freq, anchor: client.month_end_anchor, annualMonth: client.month_end_annual_month ?? "" }, closeMonth)) {
      const close = cellMap.get(`${client.id}|${closeYear}|${closeMonth}|monthend`);
      const owner = client.remit_owner_staff_id && staffById.has(client.remit_owner_staff_id) ? client.remit_owner_staff_id : brad?.id;
      if (!close?.filed_date && owner) bucketsFor(owner).monthEnd.push(client.display_name);
    }
    const mine = schedule.get(client.id);
    if (!mine) continue;
    const ownerId = client.remit_owner_staff_id && staffById.has(client.remit_owner_staff_id) ? client.remit_owner_staff_id : brad?.id;
    if (!ownerId) continue;

    for (const { month, idx, overdue } of checkMonths) {
      for (const [key, setup] of mine) {
        const scheduled = JANUARY.includes(key) ? month === "Jan" : RF.includes(key) && setup.months.includes(month);
        if (!scheduled) continue;
        const cell = cellFor(client.id, month, idx, key);
        if (cell?.client_hold) continue; // the client hasn't paid or approved: don't nag
        if (!isOutstanding(cell, setup.weFile)) continue;
        const p = bucketsFor(ownerId);
        add(overdue ? p.overdue : p.dueSoon, key, { name: client.display_name, month });
      }
    }

    // Year-end: for six months after the year-end month, until it's filed.
    const ye = mine.get("ye");
    if (ye) {
      const yem = ye.months[0];
      const yeIdx = MONTHS.indexOf(yem as (typeof MONTHS)[number]);
      const diff = (mi - yeIdx + 12) % 12;
      if (yeIdx >= 0 && diff >= 1 && diff <= 6) {
        const cell = cellMap.get(`${client.id}|${year}|${yem}|ye`);
        if (!isApproved(cell) && !cell?.paid_date && !cell?.client_hold) {
          const sent = cell?.filed_date ? new Date(`${cell.filed_date}T12:00:00`) : null;
          const dow = today.getDay();
          let status: "not_sent" | "sent_not_filed" | null = null;
          if (sent) {
            const days = Math.floor((today.getTime() - sent.getTime()) / 86400000);
            if (days >= 21 && (force || dow === 1)) status = "sent_not_filed";
          } else if (diff === 1) {
            if (force || isLastBusinessDay(today)) status = "not_sent";
          } else if (force || dow === 1) {
            status = "not_sent";
          }
          if (status) {
            const p = bucketsFor(ownerId);
            add(diff === 1 && status === "not_sent" ? p.dueSoon : p.overdue, `ye_${status}`, { name: client.display_name, month: null });
          }
        }
      }
    }
  }


  const emails: ReminderEmail[] = [];
  for (const [staffId, p] of people) {
    if (p.dueSoon.size === 0 && p.overdue.size === 0 && p.monthEnd.length === 0) continue;
    const person = staffById.get(staffId);
    if (!person?.email) continue;
    const oc = count(p.overdue);
    const dc = count(p.dueSoon);
    emails.push({
      staffId,
      to: person.email,
      name: person.full_name,
      subject: (oc > 0
        ? `⚠️ ${oc} overdue + ${dc} due soon — Remittances`
        : dc > 0
          ? `⏰ ${dc} remittance${dc !== 1 ? "s" : ""} due soon`
          : `📋 Month-end: ${new Set(p.monthEnd).size} client${new Set(p.monthEnd).size !== 1 ? "s" : ""} to close`) +
        (p.monthEnd.length > 0 && (oc > 0 || dc > 0) ? ` +${new Set(p.monthEnd).size} month-end` : ""),
      html: buildEmail(person.full_name.split(" ")[0], p, closeMonth, closeYear, tabMonth),
      items: oc + dc + new Set(p.monthEnd).size,
      cc: person.email.toLowerCase() !== CC_EMAIL ? [CC_EMAIL] : undefined,
    });
  }
  return { date: today.toDateString(), scanned: checkMonths.map((m) => m.month + (m.overdue ? " [overdue]" : " [due-soon]")), emails };
}

export async function sendResend(params: { to: string; cc?: string[]; subject: string; html: string }): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "RESEND_API_KEY is not set." };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [params.to], cc: params.cc, subject: params.subject, html: params.html }),
  });
  return res.ok ? { ok: true } : { ok: false, error: (await res.text()).slice(0, 200) };
}
