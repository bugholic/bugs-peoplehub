import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession, route, readJson } from "@/lib/authz";
import { accessRoleSchema } from "@/lib/validators";
import { assertUniqueRoleName, clerkRolesByUser, organizationRoleDefaults, serializeAccessRole, serializeBuiltInRoles } from "@/lib/access-roles";
import type { Role } from "@/lib/session";

/**
 * Custom roles, the built-in roles (Org admin, Manager, Member) with this organization's
 * permissions for them, plus the active members they can be assigned to. Role management is limited
 * to Clerk org admins: it isn't a grantable permission, so nobody can escalate themselves.
 */
export const GET = route(async () => {
  const session = await requireSession("ADMIN");
  const [roles, employees, clerkRoles, defaults] = await Promise.all([
    db.accessRole.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { employees: { where: { status: "ACTIVE" } } } } },
    }),
    db.employee.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        empCode: true,
        firstName: true,
        lastName: true,
        email: true,
        photoUrl: true,
        clerkUserId: true,
        accessRoleId: true,
        designation: { select: { name: true } },
      },
      orderBy: { firstName: "asc" },
    }),
    clerkRolesByUser(session.organizationId),
    organizationRoleDefaults(session.organizationId),
  ]);

  const orgRoleOf = (e: { clerkUserId: string | null }): Role => (e.clerkUserId && clerkRoles.get(e.clerkUserId)) || "EMPLOYEE";
  const usingBuiltIn = (role: Role) => employees.filter((e) => orgRoleOf(e) === role && (role === "ADMIN" || !e.accessRoleId)).length;

  return NextResponse.json({
    items: roles.map(serializeAccessRole),
    builtIn: serializeBuiltInRoles(defaults, usingBuiltIn),
    members: employees.map((e) => ({
      id: e.id,
      empCode: e.empCode,
      name: `${e.firstName} ${e.lastName}`.trim(),
      email: e.email,
      photoUrl: e.photoUrl,
      designation: e.designation?.name ?? null,
      accessRoleId: e.accessRoleId,
      hasLogin: e.clerkUserId !== null,
      // Clerk org role; ADMIN always has full access whatever role is assigned.
      orgRole: orgRoleOf(e),
    })),
  });
});

export const POST = route(async (req) => {
  await requireSession("ADMIN");
  const body = accessRoleSchema.parse(await readJson(req));
  await assertUniqueRoleName(body.name);
  const role = await db.accessRole.create({
    data: { name: body.name, description: body.description || null, permissions: [...new Set(body.permissions)] },
  });
  return NextResponse.json(serializeAccessRole(role), { status: 201 });
});
