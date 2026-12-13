import { NextResponse } from "next/server";
import { db, dbUnscoped } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { employeeTimeZone } from "@/lib/timezone";
import { toIsoDate } from "@/lib/dates";

export const GET = route(async () => {
  const session = await requireSession();
  const row = await db.employee.findUnique({
    where: { id: session.employeeId },
    select: {
      id: true,
      empCode: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      photoUrl: true,
      joinDate: true,
      department: { select: { id: true, name: true } },
      designation: { select: { id: true, name: true } },
      location: { select: { id: true, name: true } },
      reportingManagerId: true,
      // Your own manager is always visible to you (L1, see src/lib/visibility.ts).
      reportingManager: {
        select: { id: true, firstName: true, lastName: true, email: true, photoUrl: true, designation: { select: { name: true } } },
      },
      _count: { select: { reportees: { where: { status: "ACTIVE" } } } },
    },
  });
  const [org, timeZone] = await Promise.all([
    dbUnscoped.organization.findUnique({ where: { id: session.organizationId }, select: { bannerUrl: true, timeZone: true } }),
    employeeTimeZone(session.employeeId),
  ]);
  let employee = null;
  if (row) {
    const { _count, reportingManager: m, joinDate, ...rest } = row;
    employee = {
      ...rest,
      joinDate: toIsoDate(joinDate),
      reportingManager: m && {
        id: m.id,
        name: `${m.firstName} ${m.lastName}`.trim(),
        email: m.email,
        photoUrl: m.photoUrl,
        designation: m.designation?.name ?? null,
      },
      directReports: _count.reportees,
    };
  }
  return NextResponse.json({
    session,
    employee,
    // timeZone: the signed-in person's zone (their location's, else the org's); use it to show times and "today".
    timeZone,
    organization: { bannerUrl: org?.bannerUrl ?? null, timeZone: org?.timeZone ?? timeZone },
  });
});
