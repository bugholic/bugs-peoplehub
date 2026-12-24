import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { jwt, organization } from "better-auth/plugins";
import { expo } from "@better-auth/expo";
import { mcp } from "@better-auth/mcp";
import type { AccessControl, Role } from "better-auth/plugins/access";
import { defaultAc } from "better-auth/plugins/organization/access";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { logUserActivity, memberTarget } from "./activity-record";
import { authDb } from "./auth-db";
import { dbUnscoped } from "./prisma";
import { orgPrefix } from "./emp-code";
import { authBaseUrl, mcpResourceUrl, MCP_SCOPES } from "./mcp/config";

const newUsersAllowed = () => process.env.AUTH_ALLOW_NEW_USERS === "true";
export const organizationCreationAllowed = () => process.env.AUTH_ALLOW_ORG_CREATION === "true";

// No organization/member/invitation rights: Better Auth's /api/auth/organization/* endpoints are
// public, so what a manager may do is decided only by the app's own routes (PeopleHub permissions).
const managerRole = defaultAc.newRole({ organization: [], member: [], invitation: [], ac: ["read"] });

/** Plan cap for members added through Better Auth's own endpoints. */
async function assertSeat(organizationId: string) {
  const { assertWithinEmployeeLimit } = await import("./subscription");
  try {
    await assertWithinEmployeeLimit(organizationId, 1);
  } catch (e) {
    throw new APIError("FORBIDDEN", { message: e instanceof Error ? e.message : "Plan limit reached", code: "PLAN_LIMIT_REACHED" });
  }
}

function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

async function uniqueOrganizationSlug(name: string): Promise<string> {
  const base = slugify(name) || "org";
  if (!(await dbUnscoped.organization.findUnique({ where: { slug: base }, select: { id: true } }))) return base;
  for (let i = 0; i < 5; i++) {
    const candidate = `${base}-${Math.random().toString(36).slice(2, 6)}`;
    if (!(await dbUnscoped.organization.findUnique({ where: { slug: candidate }, select: { id: true } }))) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

async function pendingInvitation(email: string): Promise<boolean> {
  const invitation = await dbUnscoped.invitation.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, status: "pending", expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  return invitation !== null;
}

const INVITE_ONLY = "New sign-ups are currently invitation-only. Ask your organization admin to invite you.";

const googleClientId = () => process.env.GOOGLE_CLIENT_ID ?? process.env.CLIENT_ID;
const googleClientSecret = () => process.env.GOOGLE_CLIENT_SECRET ?? process.env.CLIENT_SECRET;
export const googleSignInEnabled = () => !!(googleClientId() && googleClientSecret());
const baseURL = authBaseUrl();
const previewOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter(Boolean).map((host) => `https://${host}`);
const secret = process.env.BETTER_AUTH_SECRET ?? process.env.SESSION_SECRET;

/**
 * Better Auth's public organization endpoints whose own hooks don't say who acted or which organization was opened.
 * Inviting, removing members and renaming aren't here: `roles` below leaves nobody the rights, so only the app's routes do them.
 */
const ACTIVITY_PATHS = new Set(["/organization/set-active", "/organization/leave", "/organization/update-member-role"]);

/** Records a successful call to one of ACTIVITY_PATHS from what the endpoint returned. */
async function logOrganizationEndpoint(path: string, returned: Record<string, unknown>, actor: string) {
  if (path === "/organization/set-active") {
    if (typeof returned.id === "string") await logUserActivity(returned.id, actor, { action: "access.opened", summary: "Opened the organization" });
    return;
  }
  // Both answer with the member.
  const { organizationId, userId, role } = returned;
  if (typeof organizationId !== "string" || typeof userId !== "string") return;
  if (path === "/organization/leave") return logUserActivity(organizationId, actor, { action: "members.left", summary: "Left the organization" });
  // Refused to everyone but the organization's owner.
  const target = await memberTarget(organizationId, userId);
  await logUserActivity(organizationId, actor, { action: "members.role_changed", target, summary: `Changed ${target.name}'s organization role to ${role}` });
}

export const auth = betterAuth({
  baseURL,
  // peoplehub:// is the mobile app's scheme (mobile/app.json): OAuth callbacks return to it.
  trustedOrigins: [...previewOrigins, "peoplehub://"],
  // The jwt plugin's session-token endpoint isn't used; OAuth tokens come from /oauth2/token.
  disabledPaths: ["/token"],
  ...(secret ? { secret } : {}),
  database: prismaAdapter(authDb, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      const { sendPasswordReset } = await import("./email/auth");
      await sendPasswordReset({ to: user.email, name: user.name, url });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      const { sendEmailVerification } = await import("./email/auth");
      await sendEmailVerification({ to: user.email, name: user.name, url });
    },
  },
  socialProviders:
    googleClientId() && googleClientSecret()
      ? {
          google: {
            clientId: googleClientId()!,
            clientSecret: googleClientSecret()!,
            accessType: "offline",
            prompt: "select_account consent",
          },
        }
      : {},
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ["google"],
    },
  },
  hooks: {
    // Better Auth answers a refused user creation with a fake success (to hide which emails exist),
    // so refuse here too: the person is told why. Based on invitations only, so it leaks nothing.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email" || newUsersAllowed()) return;
      const email = (ctx.body as { email?: unknown } | undefined)?.email;
      if (typeof email !== "string" || !(await pendingInvitation(email))) throw new APIError("FORBIDDEN", { message: INVITE_ONLY });
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (!ACTIVITY_PATHS.has(ctx.path)) return;
      const returned = ctx.context.returned;
      if (!returned || typeof returned !== "object" || returned instanceof Error) return;
      const actor = (await getSessionFromCtx(ctx))?.user.id;
      if (actor) await logOrganizationEndpoint(ctx.path, returned as Record<string, unknown>, actor);
    }),
  },
  databaseHooks: {
    session: {
      create: {
        // Someone in exactly one organization lands in it; otherwise /select-org asks.
        before: async (session) => {
          const memberships = await dbUnscoped.member.findMany({
            where: { userId: session.userId },
            select: { organizationId: true },
            take: 2,
          });
          if (memberships.length !== 1) return;
          return { data: { ...session, activeOrganizationId: memberships[0].organizationId } };
        },
        // Someone in several organizations is recorded when they open one (hooks.after).
        after: async (session) => {
          const organizationId = session.activeOrganizationId;
          if (typeof organizationId === "string") await logUserActivity(organizationId, session.userId, { action: "access.signed_in", summary: "Signed in" });
        },
      },
    },
    user: {
      create: {
        before: async (user) => {
          if (newUsersAllowed()) return;
          if (await pendingInvitation(user.email)) return;
          throw new APIError("FORBIDDEN", { message: INVITE_ONLY });
        },
      },
    },
  },
  plugins: [
    organization({
      ac: defaultAc as unknown as AccessControl,
      roles: { manager: managerRole as unknown as Role },
      creatorRole: "owner",
      disableOrganizationDeletion: true,
      // The plan's employee cap is the real limit; Better Auth's default of 100 members would block larger orgs.
      membershipLimit: 100_000,
      requireEmailVerificationOnInvitation: true,
      allowUserToCreateOrganization: () => organizationCreationAllowed(),
      schema: {
        organization: { modelName: "Organization" },
      },
      organizationHooks: {
        beforeCreateInvitation: async ({ invitation }) => assertSeat(invitation.organizationId),
        beforeAddMember: async ({ member }) => {
          if (member.role !== "owner") await assertSeat(member.organizationId);
        },
        beforeCreateOrganization: async ({ organization: org }) => {
          const name = org.name?.trim() || "Organization";
          const slug = await uniqueOrganizationSlug(name);
          return { data: { ...org, name, slug } };
        },
        afterCreateOrganization: async ({ organization: org, user }) => {
          await dbUnscoped.organization.update({
            where: { id: org.id },
            data: { empPrefix: orgPrefix(org.name) },
            select: { id: true },
          });
          const { ensureTrialSubscription } = await import("./subscription");
          await ensureTrialSubscription(org.id);
          await logUserActivity(org.id, user.id, { action: "organization.created", summary: `Created the organization ${org.name}` });
        },
        afterAcceptInvitation: async ({ organization: org, user }) =>
          logUserActivity(org.id, user.id, { action: "members.joined", summary: "Accepted their invitation and joined the organization" }),
        afterRejectInvitation: async ({ organization: org, user }) =>
          logUserActivity(org.id, user.id, { action: "members.invitation_declined", summary: "Declined their invitation" }),
      },
      sendInvitationEmail: async ({ id, email, organization: org, inviter }) => {
        const { sendOrganizationInvitation } = await import("./email/auth");
        await sendOrganizationInvitation({
          to: email,
          inviterName: inviter.user.name || inviter.user.email,
          organizationId: org.id,
          organizationName: org.name,
          invitationId: id,
        });
      },
    }),
    // Without disableSettingJwtHeader every getSession() signs a JWT nobody reads (and a JWKS problem breaks every page).
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/sign-in",
      consentPage: "/consent",
      resource: mcpResourceUrl(),
      scopes: ["openid", "offline_access", ...MCP_SCOPES],
      // MCP clients register themselves before anyone has signed in.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      // Desktop MCP clients register a http://127.0.0.1 callback without saying they're native apps.
      clientRegistrationDefaultApplicationType: "infer",
      clientRegistrationDefaultScopes: ["openid", "offline_access", ...MCP_SCOPES],
    }),
    // Mobile app: accepts its expo-origin header and hands the session cookie back through the deep link.
    expo(),
    // Must stay last: writes Set-Cookie from server actions.
    nextCookies(),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
