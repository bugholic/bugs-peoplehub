import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { presenceOf, presenceSelect } from "@/lib/presence";

/**
 * The signed-in person's department colleagues and where each stands right now: on the clock (IN),
 * checked out today (OUT) or not checked in today (NOT_IN). Current state only, no history.
 * Deliberately wider than L1 visibility (src/lib/visibility.ts): it's the department, but only
 * name, photo, designation and this status are exposed.
 */
export const GET = route(async () => {
  const session = await requireSession();
  const me = await db.employee.findUnique({
    where: { id: session.employeeId },
    select: { department: { select: { id: true, name: true } } },
  });
  if (!me?.department) return NextResponse.json({ department: null, members: [] });

  const rows = await db.employee.findMany({
    where: { departmentId: me.department.id, status: "ACTIVE", id: { not: session.employeeId } },
    select: presenceSelect,
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  return NextResponse.json({ department: me.department, members: await presenceOf(rows) });
});
