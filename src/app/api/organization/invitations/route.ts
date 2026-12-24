import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { BUILT_IN_ROLE_LABEL } from "@/lib/access-roles";
import { requirePermission, route, readJson, badRequest, conflict, forbidden, isAdmin, notFound } from "@/lib/authz";
import { dbUnscoped } from "@/lib/db";
import { addMemberSchema } from "@/lib/validators";
import { orgRoleFromRole } from "@/lib/session";
import { assertWithinEmployeeLimit } from "@/lib/subscription";
import { inviteUrl, issueInvitation } from "@/lib/invitations";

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
  const [member, pending, organization] = await Promise.all([
    dbUnscoped.member.findFirst({ where: { organizationId, user: { email: { equals: email, mode: "insensitive" } } } }),
    dbUnscoped.invitation.findFirst({ where: { organizationId, email, status: "pending", expiresAt: { gt: new Date() } } }),
    dbUnscoped.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { name: true } }),
  ]);
  if (member) throw conflict("They're already a member of this organization", "ALREADY_MEMBER");
  if (pending) throw conflict("An invitation is already pending for this email", "ALREADY_INVITED");

  const invitation = await issueInvitation({
    organizationId,
    organizationName: organization.name,
    email,
    role: orgRoleFromRole(body.role),
    inviterId: session.userId,
  });
  await logActivity(session, { action: "members.invited", target: { name: email }, summary: `Invited ${email} as ${BUILT_IN_ROLE_LABEL[body.role]}` });
  return NextResponse.json(invitation, { status: 201 });
});

/** Revokes a pending invitation: `?id=…`. */
export const DELETE = route(async (req) => {
  const session = await requirePermission("org.members");
  const id = new URL(req.url).searchParams.get("id");
  if (!id) throw badRequest("Missing invitation id", "MISSING_ID");
  const invitation = await dbUnscoped.invitation.findFirst({ where: { id, organizationId: session.organizationId }, select: { email: true } });
  const { count } = await dbUnscoped.invitation.updateMany({
    where: { id, organizationId: session.organizationId, status: "pending" },
    data: { status: "canceled" },
  });
  if (!count || !invitation) throw notFound("Invitation");
  await logActivity(session, { action: "members.invitation_revoked", target: { name: invitation.email }, summary: `Revoked the invitation for ${invitation.email}` });
  return NextResponse.json({ ok: true });
});
