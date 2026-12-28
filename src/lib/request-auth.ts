import { cache } from "react";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { verifyToken } from "@clerk/backend";
import { auth } from "./auth";
import { dbUnscoped } from "./prisma";
import { memo } from "./request-memo";

export type RequestUser = {
  id: string;
  email: string;
  name: string;
  firstName?: string | null;
  lastName?: string | null;
  emailVerified: boolean;
  image?: string | null;
};

export type RequestIdentity = {
  source: "web" | "mobile";
  /** Better Auth Session.id; absent for a Clerk bearer token. */
  sessionId?: string;
  userId: string;
  organizationId: string | null;
  orgRole: string | null;
  user: RequestUser | null;
};

function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

async function readHeaders(): Promise<Headers | null> {
  try {
    return await headers();
  } catch (err) {
    // Next signals "render this dynamically" by throwing from headers(); that must reach Next.
    unstable_rethrow(err);
    return null; // no request (cron jobs, scripts, tests)
  }
}

async function webIdentity(requestHeaders: Headers): Promise<RequestIdentity | null> {
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) return null;

  const userId = session.user.id;
  const activeOrganizationId = session.session.activeOrganizationId ?? null;
  let organizationId: string | null = null;
  let orgRole: string | null = null;
  if (activeOrganizationId) {
    const member = await dbUnscoped.member.findFirst({
      where: { organizationId: activeOrganizationId, userId },
      select: { role: true },
    });
    if (member) {
      organizationId = activeOrganizationId;
      orgRole = member.role;
    }
  }

  return {
    source: "web",
    sessionId: session.session.id,
    userId,
    organizationId,
    orgRole,
    user: {
      id: userId,
      email: session.user.email,
      name: session.user.name,
      ...splitName(session.user.name),
      emailVerified: session.user.emailVerified,
      image: session.user.image ?? null,
    },
  };
}

async function mobileIdentity(requestHeaders: Headers): Promise<RequestIdentity | null> {
  const authorization = requestHeaders.get("authorization");
  if (!authorization?.toLowerCase().startsWith("bearer ")) return null;
  const token = authorization.slice(7).trim();
  if (!token) return null;

  const secretKey = process.env.CLERK_SECRET_KEY;
  const jwtKey = process.env.CLERK_JWT_KEY;
  if (!secretKey && !jwtKey) return null;
  const authorizedParties = process.env.CLERK_AUTHORIZED_PARTIES?.split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  let claims: Record<string, unknown>;
  try {
    // Resolves to the token's claims and throws when the token is invalid or expired.
    claims = (await verifyToken(token, {
      ...(secretKey ? { secretKey } : {}),
      ...(jwtKey ? { jwtKey } : {}),
      ...(authorizedParties?.length ? { authorizedParties } : {}),
    })) as Record<string, unknown>;
  } catch {
    return null;
  }

  const userId = typeof claims.sub === "string" ? claims.sub : null;
  if (!userId) return null;
  // Session token v2 nests the organization in `o: { id, rol }`; v1 used org_id / org_role.
  const org = (claims.o ?? {}) as { id?: unknown; rol?: unknown };
  const claimedOrg = typeof org.id === "string" ? org.id : claims.org_id;
  const claimedRole = typeof org.rol === "string" ? org.rol : claims.org_role;
  let organizationId = typeof claimedOrg === "string" ? claimedOrg : null;
  let orgRole = typeof claimedRole === "string" ? claimedRole : null;

  const local = await dbUnscoped.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, name: true, emailVerified: true, image: true },
  });
  if (local) {
    // Membership is owned by our Member table: removing someone on the web must also lock out
    // their mobile token, whose Clerk claims still name the organization.
    if (organizationId) {
      const member = await dbUnscoped.member.findFirst({ where: { organizationId, userId }, select: { role: true } });
      if (member) orgRole = member.role;
      else {
        organizationId = null;
        orgRole = null;
      }
    }
    return {
      source: "mobile",
      userId,
      organizationId,
      orgRole,
      user: {
        id: local.id,
        email: local.email,
        name: local.name,
        ...splitName(local.name),
        emailVerified: local.emailVerified,
        image: local.image,
      },
    };
  }

  const email = typeof claims.email === "string" ? claims.email : null;
  if (!email) return { source: "mobile", userId, organizationId, orgRole, user: null };
  const claimedName =
    (typeof claims.name === "string" && claims.name) ||
    [claims.first_name, claims.last_name].filter((part): part is string => typeof part === "string").join(" ");
  const name = claimedName || email.split("@")[0];
  return {
    source: "mobile",
    userId,
    organizationId,
    orgRole,
    user: {
      id: userId,
      email,
      name,
      ...splitName(name),
      emailVerified: true,
      image: typeof claims.picture === "string" ? claims.picture : null,
    },
  };
}

const readIdentity = cache((): Promise<RequestIdentity | null> =>
  memo("request-identity", async () => {
    const requestHeaders = await readHeaders();
    if (!requestHeaders) return null;
    return (await webIdentity(requestHeaders)) ?? (await mobileIdentity(requestHeaders));
  }),
);

/**
 * Resolves the caller from either a Better Auth browser cookie session or a
 * Clerk mobile bearer token. Does not require an active organization; callers
 * decide how to handle `organizationId === null`.
 */
export function getRequestIdentity(): Promise<RequestIdentity | null> {
  return readIdentity();
}
