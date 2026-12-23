import { currentOrganizationId, db, dbUnscoped } from "../db";
import { ApiError, badRequest } from "../errors";
import { decryptSecret, encryptSecret } from "../secrets";
import type { EmailSettingsInput } from "../validators";
import { GMAIL_SMTP, appOrigin, defaultSecure, emailConfig, formatFrom, normalizeAppPassword, trySendEmail, type EmailConfig } from ".";
import { notificationEmail } from "./templates";
import { NOTIFICATION_CATALOG, type NotificationType } from "../notification-catalog";

/**
 * Each organization's own email sender (Settings → Email; `EmailSettings` table). Organizations
 * pick Gmail (their Google account + an App Password), Resend (API key), or any SMTP service.
 * Without a saved sender, the server default from env (src/lib/email#emailConfig) is used.
 * Credentials are encrypted with SECRETS_KEY (src/lib/secrets.ts) and never returned.
 */

type Row = NonNullable<Awaited<ReturnType<typeof db.emailSettings.findUnique>>>;

/** What the API returns: everything except the secret. */
function view(r: Row) {
  return {
    provider: r.provider as EmailSettingsInput["provider"],
    enabled: r.enabled,
    fromName: r.fromName,
    fromEmail: r.fromEmail,
    smtpHost: r.smtpHost,
    smtpPort: r.smtpPort,
    smtpSecure: r.smtpSecure,
    smtpUser: r.smtpUser,
    lastTestedAt: r.lastTestedAt?.toISOString() ?? null,
    lastError: r.lastError,
    updatedAt: r.updatedAt.toISOString(),
  };
}

const ownRow = async () => db.emailSettings.findUnique({ where: { organizationId: await currentOrganizationId() } });

export async function getEmailSettings() {
  const row = await ownRow();
  return { settings: row ? view(row) : null, platformDefault: emailConfig() !== null };
}

/** Every action that can send an email, with whether this organization currently sends it. */
export async function getEmailTypePrefs() {
  const organizationId = await currentOrganizationId();
  const org = await dbUnscoped.organization.findUnique({ where: { id: organizationId }, select: { emailDisabledTypes: true } });
  const disabled = new Set(org?.emailDisabledTypes ?? []);
  return NOTIFICATION_CATALOG.map((entry) => ({ ...entry, enabled: !disabled.has(entry.type) }));
}

/** Saves the actions whose email is suppressed (empty = all on). Unknown types are refused by the route schema. */
export async function saveEmailTypePrefs(disabled: readonly NotificationType[]) {
  const organizationId = await currentOrganizationId();
  const unique = [...new Set(disabled)];
  await dbUnscoped.organization.update({ where: { id: organizationId }, data: { emailDisabledTypes: unique }, select: { id: true } });
  return getEmailTypePrefs();
}

/**
 * Saves the organization's sender. A blank secret keeps the saved one, which only makes sense
 * for the same provider: a new provider (or a first save) needs its own password / API key.
 */
export async function saveEmailSettings(input: EmailSettingsInput) {
  const existing = await ownRow();
  const given = input.provider === "resend" ? input.apiKey : input.password;
  if (!given && existing?.provider !== input.provider) {
    throw badRequest(input.provider === "resend" ? "Enter the Resend API key" : input.provider === "gmail" ? "Enter the App Password" : "Enter the SMTP password", "SECRET_REQUIRED");
  }
  const secret = given ? encryptSecret(input.provider === "gmail" ? normalizeAppPassword(given) : given) : existing!.secret;
  const smtp =
    input.provider === "smtp"
      ? { smtpHost: input.smtpHost, smtpPort: input.smtpPort, smtpSecure: input.smtpSecure ?? defaultSecure(input.smtpPort), smtpUser: input.smtpUser }
      : { smtpHost: null, smtpPort: null, smtpSecure: null, smtpUser: null };
  const data = {
    provider: input.provider,
    enabled: input.enabled,
    fromName: input.fromName,
    fromEmail: input.fromEmail,
    ...smtp,
    secret,
    // New credentials or settings: the old outcome no longer describes them.
    lastError: null,
    lastTestedAt: null,
  };
  const organizationId = await currentOrganizationId();
  const row = await db.emailSettings.upsert({ where: { organizationId }, create: data, update: data });
  return { settings: view(row), platformDefault: emailConfig() !== null };
}

export async function deleteEmailSettings() {
  await db.emailSettings.deleteMany({});
}

/** The row's sender as a transport config; throws if its secret can't be decrypted. */
export function configFromRow(r: Pick<Row, "provider" | "fromName" | "fromEmail" | "smtpHost" | "smtpPort" | "smtpSecure" | "smtpUser" | "secret">): EmailConfig {
  const from = formatFrom(r.fromEmail, r.fromName);
  const secret = decryptSecret(r.secret);
  if (r.provider === "resend") return { provider: "resend", from, apiKey: secret };
  if (r.provider === "gmail") return { provider: "gmail", from, ...GMAIL_SMTP, user: r.fromEmail, pass: secret };
  return { provider: "smtp", from, host: r.smtpHost!, port: r.smtpPort!, secure: r.smtpSecure ?? defaultSecure(r.smtpPort!), user: r.smtpUser!, pass: secret };
}

export type Sender =
  | { source: "organization"; organizationId: string; config: EmailConfig; lastError: string | null }
  | { source: "default"; config: EmailConfig };

/**
 * Who sends this organization's email right now: its own sender when saved (none if it's
 * disabled or its credentials can't be read), else the server default, else nobody.
 * Doesn't fall back to the default for a broken own sender: that would mail employees from an
 * address the organization didn't choose.
 */
export async function currentSender(): Promise<Sender | null> {
  const organizationId = await currentOrganizationId();
  const row = await db.emailSettings.findUnique({ where: { organizationId } });
  if (row) {
    if (!row.enabled) return null;
    try {
      return { source: "organization", organizationId, config: configFromRow(row), lastError: row.lastError };
    } catch (err) {
      console.error("email settings unreadable for", organizationId, err);
      await recordEmailOutcome(organizationId, "The saved credentials can't be read (the server's SECRETS_KEY changed). Enter them again.");
      return null;
    }
  }
  const config = emailConfig();
  return config ? { source: "default", config } : null;
}

/**
 * Sends a sample notification to `employeeId` with the sender notifications would use right now,
 * and records the outcome on the organization's own sender. 409 with no sender, 502 when refused.
 */
export async function sendTestEmail(employeeId: string) {
  const sender = await currentSender();
  if (!sender) throw new ApiError(409, "EMAIL_NOT_CONFIGURED", "Set up and enable a sender first");
  const [me, org] = await Promise.all([
    db.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { email: true } }),
    dbUnscoped.organization.findUnique({ where: { id: await currentOrganizationId() }, select: { name: true } }),
  ]);
  const result = await trySendEmail(
    sender.config,
    notificationEmail({
      to: me.email,
      title: "Test email from PeopleHub",
      body: `Notification emails for your organization will look like this. Sent with ${PROVIDER_NAMES[sender.config.provider]} from ${sender.config.from}.`,
      link: "/configure-peopleshub",
      organizationName: org?.name,
      origin: appOrigin(),
    }),
  );
  if (sender.source === "organization") await recordEmailOutcome(sender.organizationId, result.ok ? null : result.error, { tested: true });
  if (!result.ok) throw new ApiError(502, "EMAIL_SEND_FAILED", result.error);
  return { sentTo: me.email, provider: sender.config.provider };
}

const PROVIDER_NAMES: Record<EmailConfig["provider"], string> = { gmail: "Gmail", smtp: "SMTP", resend: "Resend" };

/**
 * Keeps `lastError` current so admins see a broken sender on the Settings page. Uses the
 * unscoped client with an explicit org: it also runs from `after()`, after the request's
 * tenant context is gone. `tested` also stamps `lastTestedAt`.
 */
export async function recordEmailOutcome(organizationId: string, error: string | null, opts: { tested?: boolean } = {}) {
  try {
    await dbUnscoped.emailSettings.updateMany({
      where: { organizationId },
      data: { lastError: error, ...(opts.tested ? { lastTestedAt: new Date() } : {}) },
    });
  } catch (err) {
    console.error("recording email outcome failed", organizationId, err);
  }
}
