import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { requirePermission, route, readJson, badRequest, conflict, forbidden, isAdmin } from "@/lib/authz";
import { addMemberSchema } from "@/lib/validators";
import { orgRoleFromRole } from "@/lib/session";
import { assertWithinEmployeeLimit } from "@/lib/subscription";
import { appOrigin } from "@/lib/email";

type ClerkError = { errors?: { code?: string; longMessage?: string; message?: string }[] };

/** Pending Clerk invitations of the active organization. */
export const GET = route(async () => {
  const session = await requirePermission("org.members");
  const clerk = await clerkClient();
  const { data } = await clerk.organizations.getOrganizationInvitationList({
    organizationId: session.organizationId,
    status: ["pending"],
    limit: 100,
  });
  return NextResponse.json({
    invitations: data.map((i) => ({ id: i.id, email: i.emailAddress, role: i.role, url: i.url, createdAt: i.createdAt })),
  });
});

/**
 * Invites someone by email with a Clerk organization invitation. The link opens /sign-up (or
 * sign-in) with a `__clerk_ticket`; completing it accepts the invitation, so the new user is a
 * member with the organization already active and never reaches Clerk's choose/create-organization
 * step. Their Employee record is created/linked on first visit (see provisionEmployee).
 */
export const POST = route(async (req) => {
  const session = await requirePermission("org.members");
  const body = addMemberSchema.parse(await readJson(req));
  if (body.role === "ADMIN" && !isAdmin(session)) throw forbidden("Only organization admins can invite another admin");
  await assertWithinEmployeeLimit(session.organizationId, 1);

  const origin = appOrigin();
  const clerk = await clerkClient();
  try {
    const inv = await clerk.organizations.createOrganizationInvitation({
      organizationId: session.organizationId,
      emailAddress: body.email,
      role: orgRoleFromRole(body.role),
      inviterUserId: session.userId,
      ...(origin ? { redirectUrl: `${origin}/sign-up` } : {}),
    });
    return NextResponse.json({ id: inv.id, email: inv.emailAddress, role: inv.role, url: inv.url }, { status: 201 });
  } catch (e) {
    const err = (e as ClerkError).errors?.[0];
    if (err?.code === "duplicate_record") throw conflict("An invitation is already pending for this email", "ALREADY_INVITED");
    if (err?.code === "already_a_member_in_organization") throw conflict("They're already a member of this organization", "ALREADY_MEMBER");
    if (err) throw badRequest(err.longMessage ?? err.message ?? "Clerk rejected the request", "CLERK_ERROR");
    throw e;
  }
});

/** Revokes a pending invitation: `?id=orginv_…`. */
export const DELETE = route(async (req) => {
  const session = await requirePermission("org.members");
  const id = new URL(req.url).searchParams.get("id");
  if (!id) throw badRequest("Missing invitation id", "MISSING_ID");
  const clerk = await clerkClient();
  await clerk.organizations.revokeOrganizationInvitation({
    organizationId: session.organizationId,
    invitationId: id,
    requestingUserId: session.userId,
  });
  return NextResponse.json({ ok: true });
});
