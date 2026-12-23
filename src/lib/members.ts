import { randomUUID } from "node:crypto";
import { dbUnscoped } from "./db";

/**
 * Organization membership writes for the app's own routes. They write the Better Auth tables
 * directly: PeopleHub permissions (already checked by the caller) decide who may do this, not
 * Better Auth's organization roles.
 */

export type MemberRole = "owner" | "admin" | "manager" | "member";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

/** False when the user is already a member. */
export async function addMember(organizationId: string, userId: string, role: MemberRole): Promise<boolean> {
  try {
    await dbUnscoped.member.create({ data: { id: randomUUID(), organizationId, userId, role } });
    return true;
  } catch (e) {
    if (isUniqueViolation(e)) return false;
    throw e;
  }
}

/** Deletes the membership and drops the organization from the person's live sessions. */
export async function removeMember(organizationId: string, userId: string): Promise<void> {
  await dbUnscoped.$transaction([
    dbUnscoped.member.deleteMany({ where: { organizationId, userId } }),
    dbUnscoped.session.updateMany({ where: { userId, activeOrganizationId: organizationId }, data: { activeOrganizationId: null } }),
  ]);
}
