import { NextResponse } from "next/server";
import { diffFields, logActivity } from "@/lib/activity";
import { readJson, requirePermission, route } from "@/lib/authz";
import { deleteEmailSettings, getEmailSettings, saveEmailSettings } from "@/lib/email/settings";
import { emailSettingsSchema } from "@/lib/validators";

/** The organization's own email sender (src/lib/email/settings.ts). Never returns the credentials. */
export const GET = route(async () => {
  await requirePermission("org.email");
  return NextResponse.json(await getEmailSettings());
});

const LOGGED_FIELDS = {
  provider: "Provider",
  enabled: "Enabled",
  fromName: "Sender name",
  fromEmail: "Sender email",
  smtpHost: "SMTP host",
  smtpPort: "SMTP port",
  smtpSecure: "SMTP TLS",
  smtpUser: "SMTP user",
};

/** Saves it without sending anything; POST ./test checks it. */
export const PUT = route(async (req) => {
  const session = await requirePermission("org.email");
  const body = emailSettingsSchema.parse(await readJson(req));
  const before = (await getEmailSettings()).settings;
  const saved = await saveEmailSettings(body);
  const newSecret = body.provider === "resend" ? body.apiKey : body.password;
  await logActivity(session, {
    action: "organization.email_updated",
    // That the credentials changed, never what they are.
    summary: `Saved the email sender ${saved.settings.fromEmail}${newSecret ? " with new credentials" : ""}`,
    changes: diffFields(LOGGED_FIELDS, before ?? {}, saved.settings),
  });
  return NextResponse.json(saved);
});

/** Forgets it and its credentials: back to the server default sender, if any. */
export const DELETE = route(async () => {
  const session = await requirePermission("org.email");
  const before = (await getEmailSettings()).settings;
  await deleteEmailSettings();
  if (before) await logActivity(session, { action: "organization.email_deleted", summary: `Removed the email sender ${before.fromEmail}` });
  return new NextResponse(null, { status: 204 });
});
