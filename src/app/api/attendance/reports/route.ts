import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { presenceOf, presenceSelect, type PresenceRow } from "@/lib/presence";

/**
 * The signed-in person's direct reports and their reporting manager, with check-in status
 * right now. Two-way visibility: managers see their reports and reports see their manager,
 * one level at a time (the same people L1 visibility already lets them see).
 */
export const GET = route(async () => {
  const session = await requireSession();
  const me = await db.employee.findUnique({
    where: { id: session.employeeId },
    select: { reportingManagerId: true },
  });
  const [rows, managerRow] = await Promise.all([
    db.employee.findMany({
      where: { reportingManagerId: session.employeeId, status: "ACTIVE" },
      select: presenceSelect,
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    me?.reportingManagerId
      ? db.employee.findFirst({
          where: { id: me.reportingManagerId, status: "ACTIVE" },
          select: presenceSelect,
        })
      : Promise.resolve(null),
  ]);
  const [members, managerPresence] = await Promise.all([
    presenceOf(rows),
    managerRow ? presenceOf([managerRow as PresenceRow]) : Promise.resolve([]),
  ]);
  return NextResponse.json({ members, manager: managerPresence[0] ?? null });
});
