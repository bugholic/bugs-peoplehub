import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { organizationTimeZone } from "@/lib/timezone";
import { parseIsoDate, todayIso } from "@/lib/dates";

type Status = "IN" | "OUT" | "NOT_IN";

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

  const [rows, orgTz] = await Promise.all([
    db.employee.findMany({
      where: { departmentId: me.department.id, status: "ACTIVE", id: { not: session.employeeId } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        photoUrl: true,
        designation: { select: { name: true } },
        location: { select: { timeZone: true } },
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    organizationTimeZone(),
  ]);

  // "Today" is each person's own (their location's zone, else the organization's).
  const now = new Date();
  const todayOf = new Map(rows.map((r) => [r.id, todayIso(now, r.location?.timeZone ?? orgTz)]));
  const logs = await db.attendanceLog.findMany({
    where: { employeeId: { in: rows.map((r) => r.id) }, date: { in: [...new Set(todayOf.values())].map(parseIsoDate) } },
    select: { employeeId: true, date: true, checkIn: true, sessions: { where: { checkOut: null }, select: { checkIn: true }, take: 1 } },
  });
  const todayLog = new Map(
    logs.filter((l) => l.date.toISOString().slice(0, 10) === todayOf.get(l.employeeId)).map((l) => [l.employeeId, l]),
  );

  const members = rows.map((r) => {
    const log = todayLog.get(r.id);
    const open = log?.sessions[0];
    const status: Status = open ? "IN" : log?.checkIn ? "OUT" : "NOT_IN";
    return {
      id: r.id,
      name: `${r.firstName} ${r.lastName}`.trim(),
      photoUrl: r.photoUrl,
      designation: r.designation?.name ?? null,
      status,
      // When the current session started; only while IN.
      since: open?.checkIn.toISOString() ?? null,
    };
  });
  return NextResponse.json({ department: me.department, members });
});
