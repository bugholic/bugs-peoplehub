import type { Permission } from "./permissions";
import type { PlanAccess } from "./plans";

export type Role = "ADMIN" | "MANAGER" | "EMPLOYEE";

/** The app-level identity: an auth user in an organization, resolved to that org's Employee row. */
export type Session = {
  /** Better Auth user id (also the preserved Clerk user id for imported users). */
  userId: string;
  /** Organization id (the tenant). */
  organizationId: string;
  employeeId: string;
  /** Organization role. ADMIN is the organization owner tier and always holds every permission. */
  role: Role;
  name: string;
  /** Job title from the employee directory, shown in the sidebar's user menu. */
  designation?: string | null;
  /** Custom access role assigned to this employee, if any (otherwise permissions follow `role`). */
  accessRole: { id: string; name: string } | null;
  /** Effective permissions, resolved once per request. */
  permissions: Permission[];
  /** The organization's plan: modules and employee cap. `active` is false when deactivated or expired. */
  plan: PlanAccess;
  /** Set when their AI assistant is acting for them (src/lib/mcp/session.ts); the activity log says so. */
  viaAssistant?: boolean;
};

/**
 * Better Auth organization role -> app role. `owner` and `admin` are built-in;
 * `manager` is our custom role. Legacy Clerk org claims (`org:admin`,
 * `org:manager`, `org:member`) are mapped too for the mobile bearer bridge.
 * Anything else is a regular employee.
 */
export function roleFromOrgRole(orgRole: string | null | undefined): Role {
  if (orgRole === "owner" || orgRole === "admin" || orgRole === "org:admin") return "ADMIN";
  if (orgRole === "manager" || orgRole === "org:manager") return "MANAGER";
  return "EMPLOYEE";
}

export const orgRoleFromRole = (role: Role) => (role === "ADMIN" ? "admin" : role === "MANAGER" ? "manager" : "member");
