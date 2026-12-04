import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Encrypts small secrets (Microsoft refresh tokens) before they're stored. The
// key is derived from MS_CLIENT_SECRET, so if that secret is ever rotated the
// stored tokens can't be read and people simply reconnect Outlook.

function key(): Buffer {
  const secret = process.env.MS_CLIENT_SECRET;
  if (!secret) throw new Error("MS_CLIENT_SECRET is not set.");
  return createHash("sha256").update(`docket-token-box:${secret}`).digest();
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64");
}

export function open(sealed: string): string {
  const raw = Buffer.from(sealed, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
