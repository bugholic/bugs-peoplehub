import { NextResponse } from "next/server";
import { route, unauthorized } from "@/lib/authz";
import { organizationChoices } from "@/lib/organization-choices";
import { getRequestIdentity } from "@/lib/request-auth";

/**
 * Organizations the signed-in user can open, before any is active (the mobile app's picker).
 * POST because it may first join them to organizations that claimed their email domain.
 */
export const POST = route(async () => {
  const identity = await getRequestIdentity();
  if (!identity?.user) throw unauthorized();
  return NextResponse.json(await organizationChoices(identity.userId, identity.user));
});
