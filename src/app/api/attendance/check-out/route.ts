import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { requireSession, route } from "@/lib/authz";
import { readPunch } from "@/lib/validators";
import { checkOut, isReplayedPunch, matchOfficeAt, resolvePunchTime, serializeLog } from "@/lib/attendance";
import { addDays, formatMinutes, parseIsoDate, todayIso } from "@/lib/dates";
import { employeeTimeZone } from "@/lib/timezone";
import { onRemoteSubmitted } from "@/lib/notification-events";

export const POST = route(async (req) => {
  const session = await requireSession();
  const { location, clientId, occurredAt } = await readPunch(req);
  const now = resolvePunchTime(occurredAt, new Date());
  // Checking out of a remote session creates today's remote request, or re-opens a decided one.
  // Note which request was already pending so HR is notified once, not on every check-out.
  // Yesterday too: an overnight check-out closes yesterday's session.
  const today = parseIsoDate(todayIso(now, await employeeTimeZone(session.employeeId)));
  const pendingBefore = await db.remoteWorkRequest.findMany({
    where: { employeeId: session.employeeId, date: { in: [today, addDays(today, -1)] }, status: "PENDING" },
    select: { id: true },
  });
  const replayed = await isReplayedPunch({ checkOutClientId: clientId });
  const log = await checkOut(session.employeeId, location, now, clientId);
  if (log.remoteRequest?.status === "PENDING" && !pendingBefore.some((p) => p.id === log.remoteRequest!.id)) {
    await onRemoteSubmitted(log.remoteRequest.id, session.organizationId);
  }
  if (!replayed) {
    await logActivity(session, {
      action: "attendance.checked_out",
      target: { id: session.employeeId, name: session.name },
      summary: `Checked out after ${formatMinutes(log.workedMinutes)} that day`,
    });
  }
  // Tell the caller where the check-out happened so the app can show it and flag a mismatch.
  const checkOutOffice = await matchOfficeAt(location);
  return NextResponse.json({
    ...serializeLog(log),
    checkOutMode: location ? (checkOutOffice ? "OFFICE" : "REMOTE") : null,
    checkOutOffice: checkOutOffice ? { id: checkOutOffice.id, name: checkOutOffice.name } : null,
  });
});
