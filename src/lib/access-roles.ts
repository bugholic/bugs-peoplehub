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
import { organizationSettings } from "./timezone";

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
  return parseRoleDefaults((await organizationSettings(organizationId)).roleDefaults);
}

export const BUILT_IN_ROLE_LABEL: Record<Role, string> = { ADMIN: "Org admin", MANAGER: "Manager", EMPLOYEE: "Member" };

const BUILT_IN_ROLE_DESCRIPTION: Record<Role, string> = {
  ADMIN: "Organization owners. Always have every permission and are the only ones who manage roles.",
  MANAGER: "Default access for people with the Manager org role and no custom role.",
  EMPLOYEE: "Default access for everyone else (the Member org role) with no custom role. Reporting managers can always approve and report on their direct reports.",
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
 * Organization role per user id, for labelling who is an org admin (always full access) and
 * what an unassigned member falls back to.
 */
export async function orgRolesByUser(organizationId: string): Promise<Map<string, Role>> {
  const members = await dbUnscoped.member.findMany({ where: { organizationId }, select: { userId: true, role: true } });
  return new Map(members.map((m) => [m.userId, roleFromOrgRole(m.role)]));
}

/**
 * Ids of active, signed-up employees who effectively hold `permission` (same rule as
 * src/lib/authz.ts via effectivePermissions).
 */
export async function employeesWithPermission(organizationId: string, permission: Permission): Promise<string[]> {
  const [employees, roles, defaults] = await Promise.all([
    db.employee.findMany({
      where: { status: "ACTIVE", clerkUserId: { not: null } },
      select: {
        id: true,
        clerkUserId: true,
        accessRole: { select: { permissions: true } },
        _count: { select: { reportees: { where: { status: "ACTIVE" } } } },
      },
    }),
    orgRolesByUser(organizationId),
    organizationRoleDefaults(organizationId),
  ]);
  return employees
    .filter((e) => effectivePermissions(roles.get(e.clerkUserId!) ?? "EMPLOYEE", e.accessRole?.permissions, defaults, e._count.reportees > 0).includes(permission))
    .map((e) => e.id);
}
