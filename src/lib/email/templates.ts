import type { EmailMessage } from ".";

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

export type NotificationEmailInput = {
  to: string;
  title: string;
  body?: string | null;
  /** App path, e.g. "/leave?tab=Approvals"; made absolute against `origin`. */
  link?: string | null;
  organizationName?: string | null;
  /** Public app origin (src/lib/email#appOrigin); without one the email has no button. */
  origin: string | null;
};

/**
 * The email copy of an in-app notification: same title and body, a button to the same page.
 * Inline styles and a table layout, which is what mail clients render reliably.
 */
export function notificationEmail(n: NotificationEmailInput): EmailMessage {
  const url = n.link && n.origin ? new URL(n.link, n.origin).toString() : null;
  const brand = n.organizationName ? `${n.organizationName} · PeopleHub` : "PeopleHub";

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;border:1px solid #e4e4e7;">
<tr><td style="padding:20px 24px 0;font-size:13px;color:#71717a;">${escape(brand)}</td></tr>
<tr><td style="padding:8px 24px 0;font-size:18px;line-height:1.4;font-weight:600;color:#18181b;">${escape(n.title)}</td></tr>
${n.body ? `<tr><td style="padding:8px 24px 0;font-size:14px;line-height:1.6;color:#3f3f46;">${escape(n.body)}</td></tr>` : ""}
${url ? `<tr><td style="padding:20px 24px 0;"><a href="${escape(url)}" style="display:inline-block;background:#18181b;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:10px 18px;border-radius:8px;">Open in PeopleHub</a></td></tr>` : ""}
<tr><td style="padding:24px;font-size:12px;line-height:1.5;color:#a1a1aa;">You're getting this because it's in your PeopleHub notifications.</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  const text = [brand, "", n.title, n.body ?? null, url ? `Open: ${url}` : null].filter((l) => l !== null).join("\n");

  return { to: n.to, subject: n.title, html, text };
}
