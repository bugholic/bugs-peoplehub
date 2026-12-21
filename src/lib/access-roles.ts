import { clerkClient } from "@clerk/nextjs/server";
import type { AccessRole } from "@/generated/prisma/client";
import { db, dbUnscoped } from "./db";
import { conflict } from "./errors";
import {
  ALL_PERMISSIONS,
  EDITABLE_BUILT_IN_ROLES,
  defaultPermissions,
  effectivePermissions,
  parseRoleDefaults,
  sanitizePermissions,
  type EditableBuiltInRole,
  type Permission,
  type RoleDefaults,
} from "./permissions";
import { roleFromOrgRole, type Role } from "./session";

export function serializeAccessRole(r: AccessRole & { _count?: { employees: number } }) {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    permissions: sanitizePermissions(r.permissions),
    memberCount: r._count?.employees ?? 0,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** The organization's own permissions for the built-in MANAGER / EMPLOYEE roles (`Organization.roleDefaults`). */
export async function organizationRoleDefaults(organizationId: string): Promise<RoleDefaults> {
  const org = await dbUnscoped.organization.findUnique({ where: { id: organizationId }, select: { roleDefaults: true } });
  return parseRoleDefaults(org?.roleDefaults);
}

export const BUILT_IN_ROLE_LABEL: Record<Role, string> = { ADMIN: "Org admin", MANAGER: "Manager", EMPLOYEE: "Member" };

const BUILT_IN_ROLE_DESCRIPTION: Record<Role, string> = {
  ADMIN: "Organization owners. Always have every permission and are the only ones who manage roles.",
  MANAGER: "Default access for people with the Manager org role and no custom role.",
  EMPLOYEE: "Default access for everyone else (the Member org role) with no custom role.",
};

/**
 * The three built-in roles as /roles shows them. `memberCount` is the active members who
 * actually get this access: admins, or people with that org role and no custom role.
 */
export function serializeBuiltInRoles(defaults: RoleDefaults, memberCount: (role: Role) => number) {
  return (["ADMIN", ...EDITABLE_BUILT_IN_ROLES] as const).map((key) => ({
    key,
    name: BUILT_IN_ROLE_LABEL[key],
    description: BUILT_IN_ROLE_DESCRIPTION[key],
    permissions: key === "ADMIN" ? ALL_PERMISSIONS : defaultPermissions(key, defaults),
    editable: key !== "ADMIN",
    customized: key !== "ADMIN" && defaults[key] !== undefined,
    memberCount: memberCount(key),
  }));
}

/**
 * Sets (or with `null`, clears back to the factory default) one built-in role's permissions.
 * A single jsonb update, so two admins editing different roles at once can't overwrite each other.
 */
export async function setBuiltInRoleDefaults(organizationId: string, role: EditableBuiltInRole, permissions: Permission[] | null) {
  if (permissions === null) {
    await dbUnscoped.$executeRaw`UPDATE "Organization" SET "roleDefaults" = NULLIF(COALESCE("roleDefaults", '{}'::jsonb) - ${role}::text, '{}'::jsonb) WHERE id = ${organizationId}`;
  } else {
    const list = JSON.stringify([...new Set(permissions)]);
    await dbUnscoped.$executeRaw`UPDATE "Organization" SET "roleDefaults" = COALESCE("roleDefaults", '{}'::jsonb) || jsonb_build_object(${role}::text, ${list}::jsonb) WHERE id = ${organizationId}`;
  }
}

/** Case-insensitive name uniqueness within the organization (the DB constraint is case-sensitive). */
export async function assertUniqueRoleName(name: string, exceptId?: string) {
  const clash = await db.accessRole.findFirst({
    where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
  });
  if (clash) throw conflict("A role with this name already exists", "DUPLICATE");
}

/**
 * Clerk org role per Clerk user id, for labelling who is an org admin (always full access)
 * and what an unassigned member falls back to. One Clerk API call; on failure, returns an
 * empty map and the UI treats everyone as a regular member.
 */
export async function clerkRolesByUser(organizationId: string): Promise<Map<string, Role>> {
  const roles = new Map<string, Role>();
  try {
    const clerk = await clerkClient();
    const { data } = await clerk.organizations.getOrganizationMembershipList({ organizationId, limit: 500 });
    for (const m of data) if (m.publicUserData?.userId) roles.set(m.publicUserData.userId, roleFromOrgRole(m.role));
  } catch (e) {
    console.error("Could not load Clerk memberships", e);
  }
  return roles;
}

/**
 * Ids of active, signed-up employees who effectively hold `permission` (same rule as
 * src/lib/authz.ts via effectivePermissions). One Clerk API call for org roles; if it
 * fails, Clerk admins without a custom role are missed (best effort, for notifications).
 */
export async function employeesWithPermission(organizationId: string, permission: Permission): Promise<string[]> {
  const [employees, roles, defaults] = await Promise.all([
    db.employee.findMany({
      where: { status: "ACTIVE", clerkUserId: { not: null } },
      select: { id: true, clerkUserId: true, accessRole: { select: { permissions: true } } },
    }),
    clerkRolesByUser(organizationId),
    organizationRoleDefaults(organizationId),
  ]);
  return employees
    .filter((e) => effectivePermissions(roles.get(e.clerkUserId!) ?? "EMPLOYEE", e.accessRole?.permissions, defaults).includes(permission))
    .map((e) => e.id);
}
