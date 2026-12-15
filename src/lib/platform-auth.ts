import { auth, currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { forbidden, unauthorized } from "./errors";

/**
 * Platform administrators are the people who operate the HRMS product itself (the vendor team),
 * not an organization's admins. They are identified by a comma-separated email allowlist in
 * PLATFORM_ADMIN_EMAILS; the allowlist is read on every call and fails closed when unset.
 *
 * They sign in through Clerk like everyone else but do not need an active organization to use
 * /platform: those routes never resolve an org session.
 */

export type PlatformAdmin = { id: string; email: string };

export function platformAdminEmails(): Set<string> {
  return new Set(
    (process.env.PLATFORM_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isPlatformAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return platformAdminEmails().has(email.trim().toLowerCase());
}

/** Resolve the signed-in user as a platform admin, or null. Does not require an organization. */
export async function getPlatformAdmin(): Promise<PlatformAdmin | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress ?? user?.emailAddresses[0]?.emailAddress ?? null;
  if (!isPlatformAdminEmail(email)) return null;
  return { id: userId, email: email!.toLowerCase() };
}

/** For /platform pages: /sign-in when signed out, /dashboard when signed in but not a platform admin. */
export async function requirePlatformAdminPage(): Promise<PlatformAdmin> {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/dashboard");
  return admin;
}

/** For /api/platform handlers: 401 when signed out, 403 when not a platform admin. */
export async function requirePlatformAdminApi(): Promise<PlatformAdmin> {
  const { userId } = await auth();
  if (!userId) throw unauthorized();
  const admin = await getPlatformAdmin();
  if (!admin) throw forbidden("Platform administrator access required");
  return admin;
}
