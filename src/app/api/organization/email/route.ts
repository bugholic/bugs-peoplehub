import { NextResponse } from "next/server";
import { readJson, requirePermission, route } from "@/lib/authz";
import { deleteEmailSettings, getEmailSettings, saveEmailSettings } from "@/lib/email/settings";
import { emailSettingsSchema } from "@/lib/validators";

/** The organization's own email sender (src/lib/email/settings.ts). Never returns the credentials. */
export const GET = route(async () => {
  await requirePermission("org.email");
  return NextResponse.json(await getEmailSettings());
});

/** Saves it without sending anything; POST ./test checks it. */
export const PUT = route(async (req) => {
  await requirePermission("org.email");
  return NextResponse.json(await saveEmailSettings(emailSettingsSchema.parse(await readJson(req))));
});

/** Forgets it and its credentials: back to the server default sender, if any. */
export const DELETE = route(async () => {
  await requirePermission("org.email");
  await deleteEmailSettings();
  return new NextResponse(null, { status: 204 });
});
