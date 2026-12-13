import type { Mail } from "nodemailer";

/**
 * Outgoing email (docs/TODO.md T9). One entry point, `sendEmail()`, behind a provider picked by
 * EMAIL_PROVIDER, so moving from Gmail SMTP to Resend (once there's a verified domain) is an env
 * change, not a code change:
 *
 *   EMAIL_PROVIDER=smtp    SMTP_HOST, SMTP_PORT (465), SMTP_USER, SMTP_PASS[, SMTP_SECURE]
 *                          Gmail: smtp.gmail.com + an App Password (needs 2-Step Verification).
 *   EMAIL_PROVIDER=resend  RESEND_API_KEY (and EMAIL_FROM on a domain verified in Resend)
 *   unset                  email off; sendEmail() is a no-op
 *
 * EMAIL_FROM, e.g. `PeopleHub <peoplehub.notify@gmail.com>`, defaults to SMTP_USER for smtp.
 * Best effort like notify(): failures are logged and reported as `false`, never thrown.
 */

export type EmailMessage = { to: string; subject: string; html: string; text: string };

type Env = Record<string, string | undefined>;

export type EmailConfig =
  | { provider: "smtp"; from: string; host: string; port: number; secure: boolean; user: string; pass: string }
  | { provider: "resend"; from: string; apiKey: string };

/** The configured provider, or null when email is off or its settings are incomplete. */
export function emailConfig(env: Env = process.env): EmailConfig | null {
  const provider = env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (!provider) return null;
  if (provider === "smtp") {
    const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass } = env;
    if (!host || !user || !pass) return misconfigured("smtp needs SMTP_HOST, SMTP_USER and SMTP_PASS");
    const port = Number(env.SMTP_PORT || 465);
    // 465 is implicit TLS; 587/25 upgrade with STARTTLS.
    const secure = env.SMTP_SECURE ? env.SMTP_SECURE === "true" : port === 465;
    // Gmail shows App Passwords in groups of four; spaces are not part of it.
    return { provider, from: env.EMAIL_FROM || user, host, port, secure, user, pass: pass.replace(/\s+/g, "") };
  }
  if (provider === "resend") {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return misconfigured("resend needs RESEND_API_KEY and EMAIL_FROM");
    return { provider, from: env.EMAIL_FROM, apiKey: env.RESEND_API_KEY };
  }
  return misconfigured(`unknown EMAIL_PROVIDER "${provider}" (use smtp or resend)`);
}

let warned = false;
function misconfigured(why: string): null {
  if (!warned) console.warn(`email disabled: ${why}`);
  warned = true;
  return null;
}

export const emailEnabled = (env: Env = process.env) => emailConfig(env) !== null;

// One transporter per config for the life of the (serverless) instance.
let smtp: { key: string; transporter: Mail } | null = null;
async function smtpTransport(c: Extract<EmailConfig, { provider: "smtp" }>) {
  const key = `${c.host}:${c.port}:${c.user}`;
  if (smtp?.key !== key) {
    const nodemailer = await import("nodemailer");
    smtp = { key, transporter: nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: { user: c.user, pass: c.pass } }) };
  }
  return smtp.transporter;
}

async function deliver(c: EmailConfig, m: EmailMessage) {
  if (c.provider === "smtp") {
    await (await smtpTransport(c)).sendMail({ from: c.from, to: m.to, subject: m.subject, html: m.html, text: m.text });
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${c.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: c.from, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`);
}

/** Sends one email. Returns false (and logs) when email is off or sending fails. */
export async function sendEmail(m: EmailMessage, env: Env = process.env): Promise<boolean> {
  const c = emailConfig(env);
  if (!c) return false;
  try {
    await deliver(c, m);
    return true;
  } catch (err) {
    console.error("email failed", c.provider, m.subject, err);
    return false;
  }
}

/** Public origin for links in emails: APP_URL, else the Vercel production domain, else localhost in dev. */
export function appOrigin(env: Env = process.env): string | null {
  const u = env.APP_URL || env.VERCEL_PROJECT_PRODUCTION_URL;
  if (u) return new URL(/^https?:\/\//.test(u) ? u : `https://${u}`).origin;
  return env.NODE_ENV === "production" ? null : `http://localhost:${env.PORT || 3000}`;
}
