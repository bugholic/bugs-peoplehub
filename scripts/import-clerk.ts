/**
 * One-off, idempotent import of Clerk users, organizations, memberships and pending invitations into
 * the Better Auth tables, keeping every Clerk ID. Reads Clerk; writes DATABASE_URL only with --apply.
 *
 *   npm run auth:import              # dry run: what Clerk holds and what would be skipped
 *   npm run auth:import -- --apply   # write it (back up the database first)
 *
 * Re-running adds only what is missing: it never overwrites a row, so role changes and removals made
 * in Clerk after an earlier run are not carried over.
 */
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });
import { randomUUID } from "node:crypto";
import { createClerkClient } from "@clerk/backend";
import { importedRoles, importedUser } from "../src/lib/clerk-import";
import { orgPrefix } from "../src/lib/emp-code";

const apply = process.argv.includes("--apply");

async function all<T>(page: (offset: number) => Promise<{ data: T[]; totalCount: number }>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, totalCount } = await page(rows.length);
    rows.push(...data);
    if (!data.length || rows.length >= totalCount) return rows;
  }
}

async function main() {
  if (!process.env.CLERK_SECRET_KEY) throw new Error("Set CLERK_SECRET_KEY");
  const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
  const { dbUnscoped: db } = await import("../src/lib/prisma");
  const problems: string[] = [];
  const limit = 100;

  const users = await all((offset) => clerk.users.getUserList({ limit, offset }));
  const userIds = new Set<string>();
  for (const user of users) {
    const mapped = importedUser(user);
    if (!mapped) {
      problems.push(`user ${user.id}: no verified primary email, skipped`);
      continue;
    }
    userIds.add(user.id);
    if (!apply) continue;
    const clash = await db.user.findUnique({ where: { email: mapped.email }, select: { id: true } });
    if (clash && clash.id !== user.id) {
      problems.push(`user ${user.id}: another account (${clash.id}) already uses their email, skipped`);
      userIds.delete(user.id);
      continue;
    }
    await db.user.upsert({
      where: { id: user.id },
      update: {},
      create: { id: user.id, ...mapped, emailVerified: true, image: user.hasImage ? user.imageUrl : null, createdAt: new Date(user.createdAt) },
    });
    // Link Google identities so "Continue with Google" finds the same user. Tokens can't be exported.
    for (const account of user.externalAccounts) {
      if (!account.provider.includes("google") || !account.providerUserId) continue;
      const linked = await db.account.findFirst({ where: { providerId: "google", accountId: account.providerUserId } });
      if (!linked) await db.account.create({ data: { id: randomUUID(), providerId: "google", accountId: account.providerUserId, userId: user.id } });
    }
  }

  const orgs = await all((offset) => clerk.organizations.getOrganizationList({ limit, offset }));
  let memberCount = 0;
  let inviteCount = 0;
  for (const org of orgs) {
    const memberships = await all((offset) => clerk.organizations.getOrganizationMembershipList({ organizationId: org.id, limit, offset }));
    const roles = importedRoles(
      memberships.flatMap((m) => (m.publicUserData?.userId ? [{ userId: m.publicUserData.userId, role: m.role, createdAt: m.createdAt }] : [])),
    );
    const invitations = await all((offset) =>
      clerk.organizations.getOrganizationInvitationList({ organizationId: org.id, status: ["pending"], limit, offset }),
    );
    const owner = [...roles].find(([userId, role]) => role === "owner" && userIds.has(userId))?.[0];
    if (!owner) problems.push(`organization ${org.id} (${org.name}): no importable admin`);
    memberCount += [...roles.keys()].filter((id) => userIds.has(id)).length;
    inviteCount += invitations.length;
    if (!apply) continue;

    const logo = org.hasImage ? org.imageUrl : null;
    const slug = `${org.slug || orgPrefix(org.name).toLowerCase()}-${org.id.slice(-8).toLowerCase()}`;
    const existing = await db.organization.findUnique({ where: { id: org.id }, select: { logo: true } });
    if (!existing) {
      await db.organization.create({ data: { id: org.id, name: org.name, slug, logo, empPrefix: orgPrefix(org.name), createdAt: new Date(org.createdAt) } });
    } else if (!existing.logo && logo) {
      await db.organization.update({ where: { id: org.id }, data: { logo } });
    }
    for (const [userId, role] of roles) {
      if (!userIds.has(userId)) continue;
      await db.member.upsert({
        where: { organizationId_userId: { organizationId: org.id, userId } },
        update: {},
        create: { id: randomUUID(), organizationId: org.id, userId, role },
      });
    }
    for (const invitation of invitations) {
      const email = invitation.emailAddress.toLowerCase();
      if (!owner) continue;
      if (await db.invitation.findFirst({ where: { organizationId: org.id, email, status: "pending" } })) continue;
      const role = invitation.role === "org:admin" ? "admin" : invitation.role === "org:manager" ? "manager" : "member";
      await db.invitation.create({
        data: { id: randomUUID(), organizationId: org.id, email, role, inviterId: owner, expiresAt: new Date(Date.now() + 30 * 86_400_000) },
      });
    }
  }

  console.log(`${apply ? "Imported" : "Dry run"}: Clerk has ${users.length} users (${userIds.size} importable), ${orgs.length} organizations, ${memberCount} memberships, ${inviteCount} pending invitations.`);
  if (apply) {
    const [u, o, m, i] = await Promise.all([db.user.count(), db.organization.count(), db.member.count(), db.invitation.count({ where: { status: "pending" } })]);
    console.log(`Database now has ${u} users, ${o} organizations, ${m} memberships, ${i} pending invitations.`);
    if (inviteCount) console.log("Old Clerk invitation links don't work: send each pending person the new link from Members -> Pending invitations.");
  }
  if (problems.length) console.log(`\nNeeds attention:\n- ${problems.join("\n- ")}`);
  await db.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
