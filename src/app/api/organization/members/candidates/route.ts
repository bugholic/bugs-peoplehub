import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { dbUnscoped } from "@/lib/db";
import { requirePermission, route } from "@/lib/authz";
import { verifiedEmailDomains } from "@/lib/domain-join";

/**
 * People with an account on the organization's company email domain who aren't members yet, for the
 * "Add an existing user" picker. Without a domain set there is nobody to suggest: Clerk users from
 * other companies are never listed.
 */
export const GET = route(async () => {
  const session = await requirePermission("org.members");
  const org = await dbUnscoped.organization.findUnique({ where: { id: session.organizationId }, select: { emailDomain: true } });
  const domain = org?.emailDomain;
  if (!domain) return NextResponse.json({ emailDomain: null, users: [] });

  const clerk = await clerkClient();
  const [{ data: users }, { data: memberships }] = await Promise.all([
    // `query` is a substring match over emails/names; verifiedEmailDomains below keeps exact, verified matches only.
    clerk.users.getUserList({ query: `@${domain}`, limit: 200, orderBy: "-created_at" }),
    clerk.organizations.getOrganizationMembershipList({ organizationId: session.organizationId, limit: 500 }),
  ]);
  const members = new Set(memberships.map((m) => m.publicUserData?.userId));

  const candidates = users
    .filter((u) => !members.has(u.id) && verifiedEmailDomains(u).includes(domain))
    .map((u) => {
      const email = u.emailAddresses.find((e) => e.verification?.status === "verified" && e.emailAddress.toLowerCase().endsWith(`@${domain}`))!.emailAddress;
      return { id: u.id, name: [u.firstName, u.lastName].filter(Boolean).join(" ") || email.split("@")[0], email };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return NextResponse.json({ emailDomain: domain, users: candidates });
});
