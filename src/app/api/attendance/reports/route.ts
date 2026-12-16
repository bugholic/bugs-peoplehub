import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { presenceOf, presenceSelect } from "@/lib/presence";

/**
 * The signed-in person's direct reports (the nodes one level below them in the reporting hierarchy)
 * and their check-in status right now. One-directional: managers see this for their reports, but
 * nothing here exposes a manager's status to the people under them. Same people L1 visibility
 * (src/lib/visibility.ts) already lets a manager see.
 */
export const GET = route(async () => {
  const session = await requireSession();
  const rows = await db.employee.findMany({
    where: { reportingManagerId: session.employeeId, status: "ACTIVE" },
    select: presenceSelect,
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  return NextResponse.json({ members: await presenceOf(rows) });
});
