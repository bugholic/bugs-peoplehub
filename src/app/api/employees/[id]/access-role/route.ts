import { NextResponse } from "next/server";
import { diffFields, employeeTarget, logChanges } from "@/lib/activity";
import { db } from "@/lib/db";
import { requireSession, route, readJson, notFound } from "@/lib/authz";
import { assignAccessRoleSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };

/** Assign a custom role to an employee, or `null` to fall back to their organization role's defaults. Org admins only. */
export const PUT = route<Ctx>(async (req, { params }) => {
  const session = await requireSession("ADMIN");
  const { id } = await params;
  const { accessRoleId } = assignAccessRoleSchema.parse(await readJson(req));

  const employee = await db.employee.findUnique({
    where: { id },
    select: { id: true, firstName: true, lastName: true, accessRole: { select: { name: true } } },
  });
  if (!employee) throw notFound("Employee");
  // Scoped lookup: a role id from another organization reads as not found.
  const role = accessRoleId ? await db.accessRole.findUnique({ where: { id: accessRoleId }, select: { name: true } }) : null;
  if (accessRoleId && !role) throw notFound("Role");

  await db.employee.update({ where: { id }, data: { accessRoleId } });
  const target = employeeTarget(employee);
  await logChanges(session, {
    action: "roles.assigned",
    target,
    summary: role ? `Gave ${target.name} the role ${role.name}` : `Removed ${target.name}'s custom role`,
    changes: diffFields({ role: "Role" }, { role: employee.accessRole?.name }, { role: role?.name }),
  });
  return NextResponse.json({ id, accessRoleId });
});
