import { clerkClient, type User } from "@clerk/nextjs/server";
import { dbUnscoped } from "./db";
import { assertWithinEmployeeLimit } from "./subscription";

/**
 * Join-by-email-domain. Clerk's own Verified Domains only send an invitation or a suggestion the
 * user still has to accept (and need the feature enabled on the instance), so nobody is actually
 * added. Instead each organization may claim one company domain (`Organization.emailDomain`) and
 * we create the Clerk membership ourselves when someone with a verified address on it signs in.
 */

/** Free mailbox providers: claiming one would let anyone in the world join. */
const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net",
  "mail.com", "zoho.com", "zohomail.com", "yandex.com", "yandex.ru", "rediffmail.com", "tutanota.com", "hey.com",
]);

const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeDomain(input: string): string {
  return input.trim().toLowerCase().replace(/^@/, "").replace(/\.$/, "");
}

/** Why `domain` can't be claimed, or null when it can. */
export function domainProblem(domain: string): string | null {
  if (!DOMAIN_RE.test(domain)) return "Enter a domain like acme.com";
  if (PUBLIC_EMAIL_DOMAINS.has(domain)) return `${domain} is a public email provider; use your company's own domain`;
  return null;
}

const domainOf = (email: string) => email.slice(email.lastIndexOf("@") + 1).toLowerCase();

/** Domains of the user's verified email addresses (unverified ones prove nothing). */
export function verifiedEmailDomains(user: Pick<User, "emailAddresses">): string[] {
  const domains = user.emailAddresses.filter((e) => e.verification?.status === "verified").map((e) => domainOf(e.emailAddress));
  return [...new Set(domains)];
}

type ClerkError = { errors?: { code?: string }[] };

/**
 * Adds `user` (as org:member) to every organization that claimed one of their verified email domains
 * and that they aren't in yet. Skips an organization whose plan is full. Returns the ids joined.
 * Their Employee record is created on their first visit (provisionEmployee), as for any new member.
 */
export async function joinOrganizationsByEmailDomain(user: User): Promise<string[]> {
  const domains = verifiedEmailDomains(user);
  if (!domains.length) return [];
  const orgs = await dbUnscoped.organization.findMany({ where: { emailDomain: { in: domains } }, select: { id: true } });
  if (!orgs.length) return [];

  const clerk = await clerkClient();
  const { data: memberships } = await clerk.users.getOrganizationMembershipList({ userId: user.id, limit: 100 });
  const already = new Set(memberships.map((m) => m.organization.id));

  const joined: string[] = [];
  for (const { id } of orgs) {
    if (already.has(id)) continue;
    try {
      await assertWithinEmployeeLimit(id, 1);
      await clerk.organizations.createOrganizationMembership({ organizationId: id, userId: user.id, role: "org:member" });
      joined.push(id);
    } catch (e) {
      if ((e as ClerkError).errors?.[0]?.code === "already_a_member_in_organization") continue;
      // Plan full or Clerk refused: leave them to be added by an admin rather than failing sign-in.
      console.warn(`[domain-join] could not add ${user.id} to ${id}:`, e instanceof Error ? e.message : e);
    }
  }
  return joined;
}
