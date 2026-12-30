import { dbUnscoped } from "./db";
import { conflict, notFound } from "./errors";
import { issueInvitation, inviteUrl } from "./invitations";
import { addMember } from "./members";
import type { PlatformAdmin } from "./platform-auth";
import { roleFromOrgRole } from "./session";
import { deleteObjectsWithPrefix, organizationPrefix } from "./storage";
import { assertWithinEmployeeLimit } from "./subscription";

/** Organization operations of the platform console (/platform). Callers check requirePlatformAdminApi(). */

export async function requireOrganization(organizationId: string) {
  const org = await dbUnscoped.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true } });
  if (!org) throw notFound("Organization");
  return org;
}

/**
 * Permanently deletes an organization and every row it owns, in one transaction, then its stored files.
 * Tenant tables have no foreign key to Organization, so each is listed here;
 * platform-organizations.test.ts fails when a model with `organizationId` is missing from the list.
 * User accounts are kept: people can belong to other organizations.
 */
export async function deleteOrganization(organizationId: string): Promise<{ filesDeleted: boolean }> {
  const subscription = await dbUnscoped.subscription.findUnique({
    where: { organizationId },
    select: { status: true, expiresAt: true },
  });
  if (subscription?.status === "ACTIVE" && (!subscription.expiresAt || subscription.expiresAt.getTime() > Date.now())) {
    throw conflict("Deactivate the organization's membership before deleting it", "ORG_ACTIVE");
  }
  const where = { organizationId };
  await dbUnscoped.$transaction([
    // First: locks the row nextEmpCode() increments, so no employee can be added meanwhile.
    // Cascades to Member and Invitation.
    dbUnscoped.organization.delete({ where: { id: organizationId } }),
    dbUnscoped.session.updateMany({ where: { activeOrganizationId: organizationId }, data: { activeOrganizationId: null } }),
    // Before LeaveType: LeaveRequest.leaveTypeId is ON DELETE RESTRICT.
    dbUnscoped.leaveRequest.deleteMany({ where }),
    dbUnscoped.leaveBalanceAdjustment.deleteMany({ where }),
    dbUnscoped.leaveBalance.deleteMany({ where }),
    dbUnscoped.leaveType.deleteMany({ where }),
    dbUnscoped.regularizationRequest.deleteMany({ where }),
    dbUnscoped.remoteWorkRequest.deleteMany({ where }),
    dbUnscoped.attendanceEdit.deleteMany({ where }),
    dbUnscoped.attendanceSession.deleteMany({ where }),
    dbUnscoped.attendanceLog.deleteMany({ where }),
    dbUnscoped.pushDevice.deleteMany({ where }),
    dbUnscoped.notification.deleteMany({ where }),
    // Before EventTag and Employee: both are referenced with ON DELETE RESTRICT.
    dbUnscoped.announcement.deleteMany({ where }),
    dbUnscoped.eventTag.deleteMany({ where }),
    dbUnscoped.employeeProfile.deleteMany({ where }),
    dbUnscoped.employee.deleteMany({ where }),
    dbUnscoped.accessRole.deleteMany({ where }),
    dbUnscoped.shift.deleteMany({ where }),
    dbUnscoped.holiday.deleteMany({ where }),
    dbUnscoped.location.deleteMany({ where }),
    dbUnscoped.department.deleteMany({ where }),
    dbUnscoped.designation.deleteMany({ where }),
    dbUnscoped.policy.deleteMany({ where }),
    dbUnscoped.emailSettings.deleteMany({ where }),
    dbUnscoped.idempotentRequest.deleteMany({ where }),
    dbUnscoped.activityLog.deleteMany({ where }),
    dbUnscoped.subscriptionEvent.deleteMany({ where }),
    dbUnscoped.subscription.deleteMany({ where }),
  ]);

  // After the commit: files can't be rolled back, and an orphaned file is better than a row without its file.
  try {
    await deleteObjectsWithPrefix(organizationPrefix(organizationId));
    return { filesDeleted: true };
  } catch (e) {
    console.error(`organization ${organizationId} deleted, but its stored files were not`, e);
    return { filesDeleted: false };
  }
}

/** Current admins (and owners) plus pending admin invitations. */
export async function listAdmins(organizationId: string) {
  const [members, invitations] = await Promise.all([
    dbUnscoped.member.findMany({
      where: { organizationId, role: { in: ["owner", "admin"] } },
      select: { userId: true, role: true, user: { select: { name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    dbUnscoped.invitation.findMany({
      where: { organizationId, role: "admin", status: "pending", expiresAt: { gt: new Date() } },
      select: { id: true, email: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return {
    admins: members.map((m) => ({ userId: m.userId, name: m.user.name, email: m.user.email, isOwner: m.role === "owner" })),
    invitations: invitations.map((i) => ({ ...i, url: inviteUrl(i.id) })),
  };
}

export type AssignAdminResult =
  | { outcome: "promoted" | "added" }
  | { outcome: "invited"; invitation: Awaited<ReturnType<typeof issueInvitation>> };

/**
 * Makes `email` an admin: a member is promoted, someone with a verified account is added, and anyone else
 * is invited. A pending invitation for a lower role is upgraded and sent again.
 */
export async function assignAdmin(org: { id: string; name: string }, rawEmail: string, actor: PlatformAdmin): Promise<AssignAdminResult> {
  const organizationId = org.id;
  const email = rawEmail.trim().toLowerCase();
  const user = await dbUnscoped.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, emailVerified: true, members: { where: { organizationId }, select: { role: true } } },
  });

  const membership = user?.members[0];
  if (user && membership) {
    if (roleFromOrgRole(membership.role) === "ADMIN") throw conflict("They're already an admin of this organization", "ALREADY_ADMIN");
    await dbUnscoped.member.updateMany({ where: { organizationId, userId: user.id }, data: { role: "admin" } });
    return { outcome: "promoted" };
  }

  await assertWithinEmployeeLimit(organizationId, 1);
  const pending = await dbUnscoped.invitation.findFirst({
    where: { organizationId, email: { equals: email, mode: "insensitive" }, status: "pending", expiresAt: { gt: new Date() } },
    select: { id: true, role: true },
  });

  // An unverified account doesn't prove who owns the address, so it goes through the invitation link.
  if (user?.emailVerified) {
    if (!(await addMember(organizationId, user.id, "admin"))) throw conflict("They just joined this organization; try again", "ALREADY_MEMBER");
    if (pending) await dbUnscoped.invitation.updateMany({ where: { id: pending.id, status: "pending" }, data: { status: "canceled" } });
    return { outcome: "added" };
  }

  if (pending?.role === "admin") throw conflict("An admin invitation is already pending for this email", "ALREADY_INVITED");
  const invitation = await issueInvitation({
    organizationId,
    organizationName: org.name,
    email,
    role: "admin",
    inviterId: actor.id,
    replaceId: pending?.id,
  });
  return { outcome: "invited", invitation };
}

/** Turns an admin back into a regular member. Owners and the last admin are protected, as in /api/organization/members. */
export async function removeAdmin(organizationId: string, userId: string): Promise<void> {
  const { admins } = await listAdmins(organizationId);
  const target = admins.find((a) => a.userId === userId);
  if (!target) throw notFound("Admin");
  if (target.isOwner) throw conflict("The organization owner is always an admin", "OWNER");
  if (admins.length === 1) throw conflict("An organization needs at least one admin", "LAST_ADMIN");
  await dbUnscoped.member.updateMany({ where: { organizationId, userId, role: "admin" }, data: { role: "member" } });
}

export async function revokeAdminInvitation(organizationId: string, id: string): Promise<void> {
  const { count } = await dbUnscoped.invitation.updateMany({
    where: { id, organizationId, role: "admin", status: "pending" },
    data: { status: "canceled" },
  });
  if (!count) throw notFound("Invitation");
}
