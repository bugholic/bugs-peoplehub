import { NextResponse } from "next/server";
import { diffList, logChanges } from "@/lib/activity";
import { readJson, requirePermission, route } from "@/lib/authz";
import { getEmailTypePrefs, saveEmailTypePrefs } from "@/lib/email/settings";
import { ensureOrganization } from "@/lib/org";
import { emailTypesSchema } from "@/lib/validators";

/** Every action that can send an email, with whether this organization sends it (Settings -> Email). */
export const GET = route(async () => {
  const session = await requirePermission("org.email");
  await ensureOrganization(session.organizationId);
  return NextResponse.json({ types: await getEmailTypePrefs() });
});

/** Turns emails off for the listed notification types; in-app notifications are unaffected. */
export const PUT = route(async (req) => {
  const session = await requirePermission("org.email");
  await ensureOrganization(session.organizationId);
  const { disabled } = emailTypesSchema.parse(await readJson(req));
  const on = (types: Awaited<ReturnType<typeof getEmailTypePrefs>>) => types.filter((t) => t.enabled).map((t) => t.label);
  const before = await getEmailTypePrefs();
  const types = await saveEmailTypePrefs(disabled);
  await logChanges(session, {
    action: "organization.email_types_updated",
    summary: "Changed which notifications are emailed",
    changes: diffList("Emails", on(before), on(types)),
  });
  return NextResponse.json({ types });
});
