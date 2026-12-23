import { NextResponse } from "next/server";
import { db, dbUnscoped } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { employeeTimeZone } from "@/lib/timezone";
import { todayIso, toIsoDate } from "@/lib/dates";
import { DEFAULT_YEAR_START_MONTH, cycleLabel, cycleRange, cycleYearOf } from "@/lib/year-cycle";
import { scheduledMinutes, shiftWindow } from "@/lib/shifts";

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
      shift: { select: { name: true, startTime: true, endTime: true } },
      // Your own manager is always visible to you (L1, see src/lib/visibility.ts).
      reportingManager: {
        select: { id: true, firstName: true, lastName: true, email: true, photoUrl: true, designation: { select: { name: true } } },
      },
      _count: { select: { reportees: { where: { status: "ACTIVE" } } } },
    },
  });
  const [org, timeZone, defaultShift] = await Promise.all([
    dbUnscoped.organization.findUnique({ where: { id: session.organizationId }, select: { name: true, bannerUrl: true, timeZone: true, yearStartMonth: true } }),
    employeeTimeZone(session.employeeId),
    row?.shift ? null : db.shift.findFirst({ where: { isDefault: true }, select: { name: true, startTime: true, endTime: true } }),
  ]);
  // Their own shift, else the organization's default; null when the org has no shifts.
  const s = row?.shift ?? defaultShift;
  const shift = s && {
    name: s.name,
    startTime: s.startTime,
    endTime: s.endTime,
    minutes: scheduledMinutes(s),
    // When today's shift ends (in their zone), so the dashboard can tell a break from done-for-the-day.
    endsAt: shiftWindow(s, todayIso(new Date(), timeZone), timeZone).end.toISOString(),
  };
  // The organization's year cycle (src/lib/year-cycle.ts) and the cycle today falls in, so clients pick and label
  // leave / holiday years the way the company counts them ("2026" for January-December, "2026–27" for April-March).
  const startMonth = org?.yearStartMonth ?? DEFAULT_YEAR_START_MONTH;
  const cycleYear = cycleYearOf(todayIso(new Date(), org?.timeZone ?? timeZone), startMonth);
  const yearCycle = { startMonth, year: cycleYear, label: cycleLabel(cycleYear, startMonth), ...cycleRange(cycleYear, startMonth) };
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
    shift,
    organization: { name: org?.name ?? null, bannerUrl: org?.bannerUrl ?? null, timeZone: org?.timeZone ?? timeZone, yearStartMonth: startMonth },
    yearCycle,
  });
});
