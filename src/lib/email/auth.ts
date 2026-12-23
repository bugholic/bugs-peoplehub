import { emailConfig, sendEmail, type EmailConfig } from ".";
import { authBaseUrl } from "../mcp/config";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function button(url: string, label: string): string {
  const safe = escapeHtml(url);
  return `<p><a href="${safe}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#111827;color:#fff;text-decoration:none">${escapeHtml(label)}</a></p><p style="word-break:break-all;color:#6b7280">${safe}</p>`;
}

async function organizationEmailConfig(organizationId: string): Promise<EmailConfig | null> {
  const { runAsOrganization } = await import("../db");
  return runAsOrganization(organizationId, async () => {
    const { currentSender } = await import("./settings");
    const sender = await currentSender();
    return sender?.config ?? null;
  });
}

export async function sendEmailVerification({ to, name, url }: { to: string; name?: string | null; url: string }) {
  const greeting = name ? `Hi ${escapeHtml(name)},` : "Hi,";
  await sendEmail(
    {
      to,
      subject: "Verify your PeopleHub email",
      text: `${name ? `Hi ${name},` : "Hi,"}\n\nVerify your email to finish creating your PeopleHub account:\n${url}\n\nIf you didn't create an account, you can ignore this email.`,
      html: `<p>${greeting}</p><p>Verify your email to finish creating your PeopleHub account.</p>${button(url, "Verify email")}<p style="color:#6b7280">If you didn't create an account, you can ignore this email.</p>`,
    },
    emailConfig(),
  );
}

export async function sendPasswordReset({ to, name, url }: { to: string; name?: string | null; url: string }) {
  const greeting = name ? `Hi ${escapeHtml(name)},` : "Hi,";
  await sendEmail(
    {
      to,
      subject: "Reset your PeopleHub password",
      text: `${name ? `Hi ${name},` : "Hi,"}\n\nReset your PeopleHub password with this link:\n${url}\n\nIf you didn't ask for a reset, you can ignore this email.`,
      html: `<p>${greeting}</p><p>Use this link to choose a new PeopleHub password.</p>${button(url, "Reset password")}<p style="color:#6b7280">If you didn't ask for a reset, you can ignore this email.</p>`,
    },
    emailConfig(),
  );
}

/** False when there is no sender or delivery failed (sendEmail never throws). */
export async function sendOrganizationInvitation({
  to,
  inviterName,
  organizationId,
  organizationName,
  invitationId,
}: {
  to: string;
  inviterName: string;
  organizationId: string;
  organizationName: string;
  invitationId: string;
}): Promise<boolean> {
  const url = `${authBaseUrl()}/accept-invitation/${encodeURIComponent(invitationId)}`;
  const org = escapeHtml(organizationName);
  const inviter = escapeHtml(inviterName);
  const config = await organizationEmailConfig(organizationId);
  return sendEmail(
    {
      to,
      subject: `${inviterName} invited you to ${organizationName} on PeopleHub`,
      text: `${inviter} invited you to join ${organizationName} on PeopleHub:\n${url}\n\nIf you weren't expecting this invitation, you can ignore this email.`,
      html: `<p>${inviter} invited you to join <strong>${org}</strong> on PeopleHub.</p>${button(url, "Accept invitation")}<p style="color:#6b7280">If you weren't expecting this invitation, you can ignore this email.</p>`,
    },
    config,
  );
}
