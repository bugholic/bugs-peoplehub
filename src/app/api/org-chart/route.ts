import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { visibilityFor, visibleManager, visibleWhere } from "@/lib/visibility";

/**
 * Reporting tree. `scope: "organization"` for org-wide roles (HR, admins); otherwise
 * `"team"`: only the viewer, their reporting manager and their direct reports (L1, see
 * src/lib/visibility.ts), with links to anyone outside that set removed.
 */
export const GET = route(async () => {
  const session = await requireSession();
  const visibility = await visibilityFor(session);
  const employees = await db.employee.findMany({
    where: { status: "ACTIVE", ...visibleWhere(visibility) },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      photoUrl: true,
      reportingManagerId: true,
      designation: { select: { name: true } },
    },
    orderBy: { firstName: "asc" },
  });
  const nodes = employees.map((e) => ({
    id: e.id,
    name: `${e.firstName} ${e.lastName}`,
    title: e.designation?.name ?? null,
    photoUrl: e.photoUrl,
    managerId: visibleManager(visibility, e.reportingManagerId),
  }));
  return NextResponse.json({ scope: visibility.all ? "organization" : "team", nodes });
});
