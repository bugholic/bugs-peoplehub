import type { Mail } from "nodemailer";

/**
 * Outgoing email transport (docs/TODO.md T9). Delivers one message with an explicit sender
 * config: either an organization's own (Settings → Email, src/lib/email/settings.ts) or the
 * server default read here from env:
 *
 *   EMAIL_PROVIDER=smtp    SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS[, SMTP_SECURE]
 *                          Gmail: smtp.gmail.com + an App Password (needs 2-Step Verification).
 *   EMAIL_PROVIDER=resend  RESEND_API_KEY (and EMAIL_FROM on a domain verified in Resend)
 *   unset                  no server default
 *
 * EMAIL_FROM, e.g. `PeopleHub <peoplehub.notify@gmail.com>`, defaults to SMTP_USER for smtp.
 * Best effort like notify(): failures are reported in the result, never thrown.
 */

export type EmailMessage = { to: string; subject: string; html: string; text: string };

type Env = Record<string, string | undefined>;

/** gmail is SMTP with Google's fixed settings; it's kept distinct so errors and the UI can name it. */
export type SmtpConfig = { provider: "smtp" | "gmail"; from: string; host: string; port: number; secure: boolean; user: string; pass: string };
export type ResendConfig = { provider: "resend"; from: string; apiKey: string };
export type EmailConfig = SmtpConfig | ResendConfig;

export const GMAIL_SMTP = { host: "smtp.gmail.com", port: 465, secure: true } as const;

/** 465 is implicit TLS; 587/25 upgrade with STARTTLS. */
export const defaultSecure = (port: number) => port === 465;

/** Gmail shows App Passwords in groups of four; the spaces are not part of it. */
export const normalizeAppPassword = (p: string) => p.replace(/\s+/g, "");

/** `"Acme HR" <hr@acme.com>`, or the bare address without a name. */
export function formatFrom(email: string, name?: string | null): string {
  const clean = name?.replace(/["\\\r\n<>]/g, "").trim();
  return clean ? `"${clean}" <${email}>` : email;
}

/** The server default sender from env, or null when it's unset or incomplete. */
export function emailConfig(env: Env = process.env): EmailConfig | null {
  const provider = env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (!provider) return null;
  if (provider === "smtp") {
    const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass } = env;
    if (!host || !user || !pass) return misconfigured("smtp needs SMTP_HOST, SMTP_USER and SMTP_PASS");
    const port = Number(env.SMTP_PORT || 465);
    const secure = env.SMTP_SECURE ? env.SMTP_SECURE === "true" : defaultSecure(port);
    return { provider, from: env.EMAIL_FROM || user, host, port, secure, user, pass: normalizeAppPassword(pass) };
  }
  if (provider === "resend") {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return misconfigured("resend needs RESEND_API_KEY and EMAIL_FROM");
    return { provider, from: env.EMAIL_FROM, apiKey: env.RESEND_API_KEY };
  }
  return misconfigured(`unknown EMAIL_PROVIDER "${provider}" (use smtp or resend)`);
}

let warned = false;
function misconfigured(why: string): null {
  if (!warned) console.warn(`default email sender disabled: ${why}`);
  warned = true;
  return null;
}

// Transporters live for the (serverless) instance, one per distinct SMTP login.
const transports = new Map<string, Mail>();
async function smtpTransport(c: SmtpConfig) {
  const key = JSON.stringify([c.host, c.port, c.secure, c.user, c.pass]);
  let t = transports.get(key);
  if (!t) {
    const nodemailer = await import("nodemailer");
    if (transports.size >= 50) transports.clear(); // stale logins after credential changes
    t = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: { user: c.user, pass: c.pass } });
    transports.set(key, t);
  }
  return t;
}

async function deliver(c: EmailConfig, m: EmailMessage) {
  if (c.provider === "resend") {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${c.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: c.from, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
    });
    if (!res.ok) {
      const body = await res.text();
      let reason = body;
      try {
        reason = (JSON.parse(body) as { message?: string }).message ?? body;
      } catch {}
      throw new Error(`Resend refused it (${res.status}): ${reason}`);
    }
    return;
  }
  await (await smtpTransport(c)).sendMail({ from: c.from, to: m.to, subject: m.subject, html: m.html, text: m.text });
}

export type SendResult = { ok: true } | { ok: false; error: string };

/** Sends one email and says why it failed, for the "Send test email" check and delivery bookkeeping. */
export async function trySendEmail(c: EmailConfig, m: EmailMessage): Promise<SendResult> {
  try {
    await deliver(c, m);
    return { ok: true };
  } catch (err) {
    const error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    console.error("email failed", c.provider, m.subject, error);
    return { ok: false, error };
  }
}

/** Sends one email; false when there's no sender or sending fails (already logged). */
export async function sendEmail(m: EmailMessage, config: EmailConfig | null = emailConfig()): Promise<boolean> {
  return config ? (await trySendEmail(config, m)).ok : false;
}

/** Public origin for links in emails: APP_URL, else the Vercel production domain, else localhost in dev. */
export function appOrigin(env: Env = process.env): string | null {
  const u = env.APP_URL || env.VERCEL_PROJECT_PRODUCTION_URL;
  if (u) return new URL(/^https?:\/\//.test(u) ? u : `https://${u}`).origin;
  return env.NODE_ENV === "production" ? null : `http://localhost:${env.PORT || 3000}`;
}
