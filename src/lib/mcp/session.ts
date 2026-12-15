import { clerkClient } from "@clerk/nextjs/server";
import { runAsOrganization } from "@/lib/db";
import { can, sessionForMember } from "@/lib/authz";
import { ApiError } from "@/lib/errors";
import type { Session } from "@/lib/session";

/** A Clerk organization the MCP caller belongs to. */
export type OrgChoice = { id: string; name: string; slug: string | null; role: string };

/** A problem the caller can fix (wrong or missing `organization`, no employee record): shown to the model as-is. */
export class McpSessionError extends Error {}

const describe = (o: OrgChoice) => (o.slug ? `${o.name} (${o.slug})` : o.name);

/**
 * OAuth access tokens identify a user, not an organization (there is no "active org" outside a
 * browser session), so the tenant comes from the caller's memberships: the only one they have, or
 * the one a tool call names by id, slug or name.
 */
export function pickOrganization(orgs: OrgChoice[], wanted?: string | null): OrgChoice {
  const w = wanted?.trim();
  if (w) {
    const lower = w.toLowerCase();
    const match =
      orgs.find((o) => o.id === w) ??
      orgs.find((o) => o.slug?.toLowerCase() === lower) ??
      orgs.find((o) => o.name.toLowerCase() === lower);
    if (match) return match;
    throw new McpSessionError(
      orgs.length
        ? `You aren't a member of an organization called "${w}". Your organizations: ${orgs.map(describe).join(", ")}.`
        : `You aren't a member of any organization yet. Create one by signing in to PeopleHub first.`,
    );
  }
  if (orgs.length === 1) return orgs[0];
  if (!orgs.length) {
    throw new McpSessionError("Your account isn't in any organization yet. Sign in to PeopleHub and create or join one first.");
  }
  throw new McpSessionError(
    `You belong to ${orgs.length} organizations: ${orgs.map(describe).join(", ")}. ` +
      "Ask the user which one to use, then pass it as `organization` (its name, slug or id) on every call.",
  );
}

export async function organizationsFor(userId: string): Promise<OrgChoice[]> {
  const clerk = await clerkClient();
  const { data } = await clerk.users.getOrganizationMembershipList({ userId, limit: 100 });
  return data.map((m) => ({ id: m.organization.id, name: m.organization.name, slug: m.organization.slug ?? null, role: m.role }));
}

/**
 * The app Session for an MCP request: the same identity, employee record and permissions the user
 * has in the web app for that organization, so every tool is limited to what they could do there.
 */
export async function resolveMcpSession(userId: string, wanted?: string | null): Promise<{ session: Session; organization: OrgChoice; organizations: OrgChoice[] }> {
  const organizations = await organizationsFor(userId);
  const organization = pickOrganization(organizations, wanted);
  let session: Session | null;
  try {
    session = await runAsOrganization(organization.id, () =>
      sessionForMember(userId, organization.id, organization.role, async () => (await clerkClient()).users.getUser(userId)),
    );
  } catch (e) {
    if (e instanceof ApiError && e.code === "PLAN_LIMIT_REACHED") {
      throw new McpSessionError(`${organization.name} has reached the active-employee limit of its PeopleHub plan. Ask the platform administrator to upgrade it.`);
    }
    throw e;
  }
  if (!session) {
    throw new McpSessionError(
      `You don't have an active employee profile in ${organization.name}. Ask an admin to check your record, or sign in to the web app once with a verified email.`,
    );
  }
  if (!session.plan.active) {
    throw new McpSessionError(`${organization.name}'s PeopleHub membership is deactivated or expired. Ask the platform administrator to renew it.`);
  }
  // Connecting an assistant is itself a permission (Roles & permissions → "Connect AI assistants (MCP)"); admins always hold it.
  if (!can(session, "org.mcp")) {
    throw new McpSessionError(
      `Your role in ${organization.name} doesn't allow connecting an AI assistant to PeopleHub. Ask an admin to turn on "Connect AI assistants (MCP)" for your role in Roles & permissions.`,
    );
  }
  return { session, organization, organizations };
}
