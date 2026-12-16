import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { visibilityFor, visibleWhere } from "@/lib/visibility";

export const GET = route(async () => {
  const session = await requireSession();
  const visibility = await visibilityFor(session);
  const [departments, designations, locations, shifts, accessRoles, managers] = await Promise.all([
    db.department.findMany({ orderBy: { name: "asc" } }),
    db.designation.findMany({ orderBy: { name: "asc" } }),
    db.location.findMany({ orderBy: { name: "asc" } }),
    db.shift.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, startTime: true, endTime: true, isDefault: true } }),
    db.accessRole.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.employee.findMany({
      // People pickers follow L1 visibility; org-wide roles (who edit employees) get everyone.
      where: { status: "ACTIVE", ...visibleWhere(visibility) },
      select: { id: true, firstName: true, lastName: true, empCode: true },
      orderBy: { firstName: "asc" },
    }),
  ]);
  return NextResponse.json({
    departments,
    designations,
    locations,
    shifts,
    accessRoles,
    managers: managers.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`, empCode: m.empCode })),
  });
});
