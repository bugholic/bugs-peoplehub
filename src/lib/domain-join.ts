import { dbUnscoped } from "./db";
import { logUserActivity } from "./activity-record";
import { addMember } from "./members";
import { assertWithinEmployeeLimit } from "./subscription";

/**
 * Join-by-email-domain. Each organization may claim one company domain (`Organization.emailDomain`)
 * and we create the membership ourselves when someone with a verified address on it signs in.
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

type EmailOwner = { email: string; emailVerified: boolean };

/** Domain of the user's email when verified (an unverified one proves nothing). */
export function verifiedEmailDomains(user: EmailOwner | null | undefined): string[] {
  if (!user?.emailVerified) return [];
  return [user.email.slice(user.email.lastIndexOf("@") + 1).toLowerCase()];
}

/**
 * Adds the user (as a member) to every organization that claimed their verified email domain and
 * that they aren't in yet. Skips an organization whose plan is full. Returns the ids joined.
 * Their Employee record is created on their first visit (provisionEmployee), as for any new member.
 */
export async function joinOrganizationsByEmailDomain(user: EmailOwner & { id: string }): Promise<string[]> {
  const domains = verifiedEmailDomains(user);
  if (!domains.length) return [];
  const orgs = await dbUnscoped.organization.findMany({
    where: { emailDomain: { in: domains }, members: { none: { userId: user.id } } },
    select: { id: true },
  });

  const joined: string[] = [];
  for (const { id } of orgs) {
    try {
      await assertWithinEmployeeLimit(id, 1);
      if (await addMember(id, user.id, "member")) {
        joined.push(id);
        await logUserActivity(id, user.id, { action: "members.joined", summary: "Joined the organization through the company email domain" });
      }
    } catch (e) {
      // Plan full: leave them to be added by an admin rather than failing sign-in.
      console.warn(`[domain-join] could not add ${user.id} to ${id}:`, e instanceof Error ? e.message : e);
    }
  }
  return joined;
}
