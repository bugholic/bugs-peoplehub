import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requirePermission, route, readJson, badRequest, conflict, forbidden, isAdmin, notFound } from "@/lib/authz";
import { dbUnscoped } from "@/lib/db";
import { addMemberSchema } from "@/lib/validators";
import { orgRoleFromRole } from "@/lib/session";
import { assertWithinEmployeeLimit } from "@/lib/subscription";
import { sendOrganizationInvitation } from "@/lib/email/auth";
import { authBaseUrl } from "@/lib/mcp/config";

const INVITATION_DAYS = 30;

const inviteUrl = (id: string) => `${authBaseUrl()}/accept-invitation/${encodeURIComponent(id)}`;

/** Pending invitations of the active organization. */
export const GET = route(async () => {
  const session = await requirePermission("org.members");
  const rows = await dbUnscoped.invitation.findMany({
    where: { organizationId: session.organizationId, status: "pending", expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return NextResponse.json({
    invitations: rows.map((i) => ({ id: i.id, email: i.email, role: i.role, url: inviteUrl(i.id), createdAt: i.createdAt })),
  });
});

/**
 * Invites someone by email. The link opens /accept-invitation/:id, where they sign up or sign in
 * with that address and join this organization. Their Employee record is created/linked on first
 * visit (see provisionEmployee).
 */
export const POST = route(async (req) => {
  const session = await requirePermission("org.members");
  const body = addMemberSchema.parse(await readJson(req));
  if (body.role === "ADMIN" && !isAdmin(session)) throw forbidden("Only organization admins can invite another admin");
  await assertWithinEmployeeLimit(session.organizationId, 1);

  const organizationId = session.organizationId;
  const email = body.email.trim().toLowerCase();
  const [member, pending, inviter, organization] = await Promise.all([
    dbUnscoped.member.findFirst({ where: { organizationId, user: { email: { equals: email, mode: "insensitive" } } } }),
    dbUnscoped.invitation.findFirst({ where: { organizationId, email, status: "pending", expiresAt: { gt: new Date() } } }),
    dbUnscoped.user.findUnique({ where: { id: session.userId }, select: { name: true, email: true } }),
    dbUnscoped.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } }),
  ]);
  if (member) throw conflict("They're already a member of this organization", "ALREADY_MEMBER");
  if (pending) throw conflict("An invitation is already pending for this email", "ALREADY_INVITED");
  if (!inviter) throw badRequest("Sign in on the web to invite people", "WEB_SIGN_IN_REQUIRED");

  const invitation = await dbUnscoped.invitation.create({
    data: {
      id: randomUUID(),
      organizationId,
      email,
      role: orgRoleFromRole(body.role),
      inviterId: session.userId,
      expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
    },
  });
  let emailSent = true;
  try {
    await sendOrganizationInvitation({
      to: email,
      inviterName: inviter.name || inviter.email,
      organizationId,
      organizationName: organization.name,
      invitationId: invitation.id,
    });
  } catch (e) {
    // The invitation stands: the admin can copy its link from the pending list.
    console.error("invitation email failed", e);
    emailSent = false;
  }
  return NextResponse.json({ id: invitation.id, email, role: invitation.role, url: inviteUrl(invitation.id), emailSent }, { status: 201 });
});

/** Revokes a pending invitation: `?id=…`. */
export const DELETE = route(async (req) => {
  const session = await requirePermission("org.members");
  const id = new URL(req.url).searchParams.get("id");
  if (!id) throw badRequest("Missing invitation id", "MISSING_ID");
  const { count } = await dbUnscoped.invitation.updateMany({
    where: { id, organizationId: session.organizationId, status: "pending" },
    data: { status: "canceled" },
  });
  if (!count) throw notFound("Invitation");
  return NextResponse.json({ ok: true });
});
