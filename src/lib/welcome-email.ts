const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://sd-company-hub.vercel.app";

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Sends the "welcome to the Hub" email through Resend. It has no sign-in link
 * or password in it, so it never expires: it points the person at the Hub and
 * tells them to use "First time here" with this email address.
 */
export async function sendWelcomeEmail(email: string, fullName: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "RESEND_API_KEY isn't set, so no email was sent." };

  const first = escapeHtml(fullName.split(" ")[0] || "there");
  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#0f172a;line-height:1.5;max-width:520px">
  <h2 style="margin:0 0 12px">Welcome to the S+D Company Hub</h2>
  <p>Hi ${first},</p>
  <p>Your Company Hub account is ready. It's where you'll log your time and, if you work on cleanups, track your checklists.</p>
  <p><strong>To get started (takes a minute):</strong></p>
  <ol>
    <li>Open <a href="${APP_URL}">${APP_URL.replace("https://", "")}</a></li>
    <li>Click <strong>&ldquo;First time here, or forgot your password?&rdquo;</strong></li>
    <li>Enter this email address (<strong>${escapeHtml(email)}</strong>) and click <strong>Email me a link</strong></li>
    <li>Open the email we send you <strong>on the same computer</strong>, click the button, and choose your password</li>
  </ol>
  <p>After that, you can sign in any time with your email and password. Bookmark the page so it's easy to find.</p>
  <p>Questions? Just reply to Brad.</p>
  <p style="color:#64748b;font-size:13px">S+D Accounting</p>
</div>`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "S+D Company Hub <no-reply@sdaccounting.ca>",
        to: [email],
        subject: "Welcome to the S+D Company Hub",
        html,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      return { ok: false, error: `Resend refused it (${res.status}): ${body.slice(0, 200)}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't reach Resend." };
  }
}
