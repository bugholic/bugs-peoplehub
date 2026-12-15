import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { dbUnscoped } from "@/lib/db";
import { verifiedEmailDomains } from "@/lib/domain-join";
import { requirePermission, route, readJson, badRequest, notFound, conflict, forbidden, isAdmin } from "@/lib/authz";
import { addMemberSchema } from "@/lib/validators";
import { orgRoleFromRole } from "@/lib/session";
import { assertWithinEmployeeLimit } from "@/lib/subscription";
type ClerkError = { status?: number; errors?: { code?: string; longMessage?: string; message?: string }[] };

/**
 * Adds an EXISTING Clerk user to the active organization without sending an email
 * (for instances where email invitations aren't available). They must already have signed up.
 * Their Employee record is created/linked on their first visit (see provisionEmployee).
 */
export const POST = route(async (req) => {
  const session = await requirePermission("org.members");
  const body = addMemberSchema.parse(await readJson(req));
  if (body.role === "ADMIN" && !isAdmin(session)) throw forbidden("Only organization admins can add another admin");
  // Adding a member leads to an employee record on their first visit; fail early when the plan is full.
  await assertWithinEmployeeLimit(session.organizationId, 1);

  // Only people on the organization's company email domain can be added this way.
  const org = await dbUnscoped.organization.findUnique({ where: { id: session.organizationId }, select: { emailDomain: true } });
  const domain = org?.emailDomain;
  if (!domain) throw badRequest("Set the company email domain first. Only people with an address on it can be added.", "DOMAIN_NOT_SET");

  const clerk = await clerkClient();
  const { data: users } = await clerk.users.getUserList({ emailAddress: [body.email], limit: 1 });
  const user = users[0];
  if (!user) throw notFound("A Clerk account with this email (ask them to sign up first)");
  if (!verifiedEmailDomains(user).includes(domain)) {
    throw badRequest(`Only people with a verified @${domain} email address can be added.`, "EMAIL_DOMAIN_MISMATCH");
  }

  try {
    await clerk.organizations.createOrganizationMembership({
      organizationId: session.organizationId,
      userId: user.id,
      role: orgRoleFromRole(body.role),
    });
  } catch (e) {
    const err = (e as ClerkError).errors?.[0];
    if (err?.code === "already_a_member_in_organization") throw conflict("They're already a member of this organization", "ALREADY_MEMBER");
    // e.g. the org:manager custom role hasn't been created in the Clerk Dashboard yet.
    if (err) throw badRequest(err.longMessage ?? err.message ?? "Clerk rejected the request", "CLERK_ERROR");
    throw e;
  }
  return NextResponse.json({ ok: true }, { status: 201 });
});
