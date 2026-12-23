import { NextResponse } from "next/server";
import { badRequest, readJson, route } from "@/lib/authz";
import { requirePlatformAdminApi } from "@/lib/platform-auth";
import { assignAdmin, listAdmins, removeAdmin, requireOrganization, revokeAdminInvitation } from "@/lib/platform-organizations";
import { assignAdminSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ organizationId: string }> };

/** The organization's admins and pending admin invitations. */
export const GET = route<Ctx>(async (_req, ctx) => {
  await requirePlatformAdminApi();
  const org = await requireOrganization((await ctx.params).organizationId);
  return NextResponse.json(await listAdmins(org.id));
});

/** Makes someone an admin by email: promotes a member, adds an existing account, or sends an invitation. */
export const POST = route<Ctx>(async (req, ctx) => {
  const actor = await requirePlatformAdminApi();
  const org = await requireOrganization((await ctx.params).organizationId);
  const { email } = assignAdminSchema.parse(await readJson(req));
  return NextResponse.json(await assignAdmin(org, email, actor));
});

/** `?userId=…` makes an admin a regular member; `?invitationId=…` revokes a pending admin invitation. */
export const DELETE = route<Ctx>(async (req, ctx) => {
  await requirePlatformAdminApi();
  const org = await requireOrganization((await ctx.params).organizationId);
  const query = new URL(req.url).searchParams;
  const userId = query.get("userId");
  const invitationId = query.get("invitationId");
  if (userId) await removeAdmin(org.id, userId);
  else if (invitationId) await revokeAdminInvitation(org.id, invitationId);
  else throw badRequest("Missing user or invitation id", "MISSING_ID");
  return NextResponse.json({ ok: true });
});
