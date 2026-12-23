import { randomUUID } from "node:crypto";
import { dbUnscoped } from "../db";
import { orgPrefix } from "../emp-code";

/** The organization row Better Auth's hook (or the import) would have created. */
export const seedOrg = (id: string, name = id) =>
  dbUnscoped.organization.upsert({ where: { id }, update: {}, create: { id, name, slug: id, empPrefix: orgPrefix(name) } });

/** Signed-up users and their organization roles (`Member`), which org-role lookups read. */
export async function seedMembers(organizationId: string, roles: Record<string, string>) {
  await seedOrg(organizationId);
  for (const [userId, role] of Object.entries(roles)) {
    await dbUnscoped.user.upsert({
      where: { id: userId },
      update: {},
      create: { id: userId, name: userId, email: `${userId}@seed.test`.toLowerCase(), emailVerified: true },
    });
    await dbUnscoped.member.upsert({
      where: { organizationId_userId: { organizationId, userId } },
      update: { role },
      create: { id: randomUUID(), organizationId, userId, role },
    });
  }
}

export const deleteUsers = (ids: string[]) => dbUnscoped.user.deleteMany({ where: { id: { in: ids } } });
