/** Mapping rules for the one-off Clerk -> Better Auth import (scripts/import-clerk.ts). */
import type { MemberRole } from "./members";

type ClerkUserLike = {
  firstName: string | null;
  lastName: string | null;
  primaryEmailAddressId: string | null;
  emailAddresses: { id: string; emailAddress: string; verification: { status: string } | null }[];
};

/** Null when there is no verified primary email: such a user couldn't sign in or be matched to an employee. */
export function importedUser(user: ClerkUserLike): { email: string; name: string } | null {
  const primary = user.emailAddresses.find((e) => e.id === user.primaryEmailAddressId);
  if (!primary || primary.verification?.status !== "verified") return null;
  const email = primary.emailAddress.toLowerCase();
  return { email, name: [user.firstName, user.lastName].filter(Boolean).join(" ") || email.split("@")[0] };
}

/**
 * org:admin -> admin, org:manager -> manager, anything else -> member. The longest-standing admin
 * becomes the owner (Better Auth organizations have one).
 */
export function importedRoles(memberships: { userId: string; role: string; createdAt: number }[]): Map<string, MemberRole> {
  const owner = memberships.filter((m) => m.role === "org:admin").sort((a, b) => a.createdAt - b.createdAt)[0];
  return new Map(
    memberships.map((m) => [
      m.userId,
      m.userId === owner?.userId ? "owner" : m.role === "org:admin" ? "admin" : m.role === "org:manager" ? "manager" : "member",
    ]),
  );
}
