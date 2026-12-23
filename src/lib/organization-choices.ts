import { dbUnscoped } from "./db";
import { joinOrganizationsByEmailDomain } from "./domain-join";
import type { RequestUser } from "./request-auth";
import { roleFromOrgRole, type Role } from "./session";

export type OrganizationChoices = {
  organizations: { id: string; name: string; role: Role }[];
  invitations: { id: string; organizationName: string }[];
  /** Ids of organizations joined just now because they claimed the user's email domain. */
  joined: string[];
};

/** What someone without an active organization can open: the web's /select-org and the mobile app's picker. */
export async function organizationChoices(userId: string, user: RequestUser): Promise<OrganizationChoices> {
  // Someone whose verified email is on a company domain an organization claimed joins it here.
  const joined = await joinOrganizationsByEmailDomain(user);
  const [memberships, invitations] = await Promise.all([
    dbUnscoped.member.findMany({
      where: { userId },
      select: { role: true, organization: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    dbUnscoped.invitation.findMany({
      where: { email: { equals: user.email, mode: "insensitive" }, status: "pending", expiresAt: { gt: new Date() } },
      select: { id: true, organization: { select: { name: true } } },
    }),
  ]);
  return {
    organizations: memberships.map((m) => ({ id: m.organization.id, name: m.organization.name, role: roleFromOrgRole(m.role) })),
    invitations: invitations.map((i) => ({ id: i.id, organizationName: i.organization.name })),
    joined,
  };
}
