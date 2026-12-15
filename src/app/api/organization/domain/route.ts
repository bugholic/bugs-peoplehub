import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { dbUnscoped } from "@/lib/db";
import { badRequest, conflict, forbidden, isAdmin, readJson, requirePermission, route } from "@/lib/authz";
import { ensureOrganization } from "@/lib/org";
import { domainProblem, normalizeDomain, verifiedEmailDomains } from "@/lib/domain-join";
import { emailDomainSchema } from "@/lib/validators";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

/** The organization's company email domain, and the caller's own verified domains (the only ones they may claim). */
export const GET = route(async () => {
  const session = await requirePermission("org.members");
  const org = await ensureOrganization(session.organizationId);
  const user = await (await clerkClient()).users.getUser(session.userId);
  return NextResponse.json({ emailDomain: org.emailDomain, canEdit: isAdmin(session), ownDomains: verifiedEmailDomains(user) });
});

/**
 * Admins set (or clear, with null) the company email domain. To stop an organization claiming someone
 * else's company, the admin must hold a verified address on that domain themselves; public mail
 * providers are refused, and a domain belongs to at most one organization.
 */
export const PUT = route(async (req) => {
  const session = await requirePermission("org.members");
  if (!isAdmin(session)) throw forbidden("Only organization admins can change the company email domain");
  const body = emailDomainSchema.parse(await readJson(req));
  await ensureOrganization(session.organizationId);

  let emailDomain: string | null = null;
  if (body.emailDomain !== null && body.emailDomain.trim() !== "") {
    emailDomain = normalizeDomain(body.emailDomain);
    const problem = domainProblem(emailDomain);
    if (problem) throw badRequest(problem, "INVALID_DOMAIN");
    const user = await (await clerkClient()).users.getUser(session.userId);
    if (!verifiedEmailDomains(user).includes(emailDomain)) {
      throw forbidden(`You can only use a domain you have a verified email address on (add and verify an @${emailDomain} address in your account first)`);
    }
  }

  try {
    const org = await dbUnscoped.organization.update({ where: { id: session.organizationId }, data: { emailDomain }, select: { emailDomain: true } });
    return NextResponse.json(org);
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("Another organization already uses this domain", "DOMAIN_TAKEN");
    throw e;
  }
});
