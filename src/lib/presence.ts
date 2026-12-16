import { db } from "./db";
import { organizationTimeZone } from "./timezone";
import { parseIsoDate, todayIso } from "./dates";

export type PresenceStatus = "IN" | "OUT" | "NOT_IN";

export type PresenceRow = {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  designation: { name: string } | null;
  location: { timeZone: string | null } | null;
};

/** The `select` PresenceRow needs; spread it into the employee query. */
export const presenceSelect = {
  id: true,
  firstName: true,
  lastName: true,
  photoUrl: true,
  designation: { select: { name: true } },
  location: { select: { timeZone: true } },
} as const;

/**
 * Where each person stands right now: on the clock (IN), checked out today (OUT) or not checked in
 * today (NOT_IN). "Today" is each person's own (their location's zone, else the organization's).
 */
export async function presenceOf(rows: PresenceRow[]) {
  if (rows.length === 0) return [];
  const orgTz = await organizationTimeZone();
  const now = new Date();
  const todayOf = new Map(rows.map((r) => [r.id, todayIso(now, r.location?.timeZone ?? orgTz)]));
  const logs = await db.attendanceLog.findMany({
    where: { employeeId: { in: rows.map((r) => r.id) }, date: { in: [...new Set(todayOf.values())].map(parseIsoDate) } },
    select: { employeeId: true, date: true, checkIn: true, sessions: { where: { checkOut: null }, select: { checkIn: true }, take: 1 } },
  });
  const todayLog = new Map(
    logs.filter((l) => l.date.toISOString().slice(0, 10) === todayOf.get(l.employeeId)).map((l) => [l.employeeId, l]),
  );
  return rows.map((r) => {
    const log = todayLog.get(r.id);
    const open = log?.sessions[0];
    const status: PresenceStatus = open ? "IN" : log?.checkIn ? "OUT" : "NOT_IN";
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
}
