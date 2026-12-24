import { NextResponse } from "next/server";
import { diffFields, logActivity, logChanges } from "@/lib/activity";
import { memberTarget } from "@/lib/activity-record";
import { BUILT_IN_ROLE_LABEL } from "@/lib/access-roles";
import { z } from "zod";
import { dbUnscoped } from "@/lib/db";
import { verifiedEmailDomains } from "@/lib/domain-join";
import { requirePermission, requireSession, route, readJson, badRequest, notFound, conflict, forbidden, isAdmin } from "@/lib/authz";
import { addMember, removeMember } from "@/lib/members";
import { addMemberSchema } from "@/lib/validators";
import { orgRoleFromRole, roleFromOrgRole, type Session } from "@/lib/session";
import { assertWithinEmployeeLimit } from "@/lib/subscription";

/** Members of the active organization. */
export const GET = route(async () => {
  const session = await requirePermission("org.members");
  const members = await dbUnscoped.member.findMany({
    where: { organizationId: session.organizationId },
    select: { userId: true, role: true, createdAt: true, user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({
    members: members.map((m) => ({
      userId: m.userId,
      name: m.user.name,
      email: m.user.email,
      role: roleFromOrgRole(m.role),
      isOwner: m.role === "owner",
      isSelf: m.userId === session.userId,
      joinedAt: m.createdAt,
    })),
  });
});

/**
 * Adds an EXISTING user to the active organization without sending an email. They must already
 * have signed up. Their Employee record is created/linked on their first visit (see provisionEmployee).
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

  const user = await dbUnscoped.user.findFirst({ where: { email: { equals: body.email, mode: "insensitive" } } });
  if (!user) throw notFound("An account with this email (ask them to sign up first)");
  if (!verifiedEmailDomains(user).includes(domain)) {
    throw badRequest(`Only people with a verified @${domain} email address can be added.`, "EMAIL_DOMAIN_MISMATCH");
  }

  if (!(await addMember(session.organizationId, user.id, orgRoleFromRole(body.role)))) {
    throw conflict("They're already a member of this organization", "ALREADY_MEMBER");
  }
  const target = await memberTarget(session.organizationId, user.id);
  await logActivity(session, { action: "members.added", target, summary: `Added ${target.name} to the organization as ${BUILT_IN_ROLE_LABEL[body.role]}` });
  return NextResponse.json({ ok: true }, { status: 201 });
});

const memberRoleSchema = z.object({ userId: z.string().min(1), role: z.enum(["ADMIN", "MANAGER", "EMPLOYEE"]) }).strict();

/** The target of a role change or removal, refusing changes that could lock the organization out. */
async function changeableMember(session: Session, userId: string) {
  if (userId === session.userId) throw badRequest("You can't change your own membership; ask another admin", "SELF_CHANGE");
  const members = await dbUnscoped.member.findMany({
    where: { organizationId: session.organizationId },
    select: { userId: true, role: true },
  });
  const target = members.find((m) => m.userId === userId);
  if (!target) throw notFound("Member");
  if (target.role === "owner") throw forbidden("The organization owner can't be changed or removed");
  const otherAdmins = members.filter((m) => m.userId !== userId && roleFromOrgRole(m.role) === "ADMIN");
  if (roleFromOrgRole(target.role) === "ADMIN" && !otherAdmins.length) throw conflict("An organization needs at least one admin", "LAST_ADMIN");
  return target;
}

/** Changes a member's organization role. Organization admins only. */
export const PATCH = route(async (req) => {
  const session = await requireSession("ADMIN");
  const body = memberRoleSchema.parse(await readJson(req));
  const member = await changeableMember(session, body.userId);
  await dbUnscoped.member.updateMany({
    where: { organizationId: session.organizationId, userId: body.userId },
    data: { role: orgRoleFromRole(body.role) },
  });
  const target = await memberTarget(session.organizationId, body.userId);
  await logChanges(session, {
    action: "members.role_changed",
    target,
    summary: `Changed ${target.name}'s organization role to ${BUILT_IN_ROLE_LABEL[body.role]}`,
    changes: diffFields({ role: "Organization role" }, { role: BUILT_IN_ROLE_LABEL[roleFromOrgRole(member.role)] }, { role: BUILT_IN_ROLE_LABEL[body.role] }),
  });
  return NextResponse.json({ ok: true });
});

/** Removes a member from the organization: `?userId=…`. Their employee record is kept. */
export const DELETE = route(async (req) => {
  const session = await requireSession("ADMIN");
  const userId = new URL(req.url).searchParams.get("userId");
  if (!userId) throw badRequest("Missing user id", "MISSING_ID");
  await changeableMember(session, userId);
  const target = await memberTarget(session.organizationId, userId);
  await removeMember(session.organizationId, userId);
  await logActivity(session, { action: "members.removed", target, summary: `Removed ${target.name} from the organization` });
  return NextResponse.json({ ok: true });
});
