import { NextResponse } from "next/server";
import { dbUnscoped } from "@/lib/db";
import { requirePermission, route } from "@/lib/authz";

/**
 * People with a verified account on the organization's company email domain who aren't members yet,
 * for the "Add an existing user" picker. Without a domain set there is nobody to suggest: users from
 * other companies are never listed.
 */
export const GET = route(async () => {
  const session = await requirePermission("org.members");
  const org = await dbUnscoped.organization.findUnique({ where: { id: session.organizationId }, select: { emailDomain: true } });
  const domain = org?.emailDomain;
  if (!domain) return NextResponse.json({ emailDomain: null, users: [] });

  const users = await dbUnscoped.user.findMany({
    where: {
      emailVerified: true,
      email: { endsWith: `@${domain}`, mode: "insensitive" },
      members: { none: { organizationId: session.organizationId } },
    },
    select: { id: true, name: true, email: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const candidates = users
    .map((u) => ({ id: u.id, name: u.name || u.email.split("@")[0], email: u.email }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return NextResponse.json({ emailDomain: domain, users: candidates });
});
