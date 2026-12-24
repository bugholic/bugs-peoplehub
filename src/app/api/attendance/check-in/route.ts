import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { requireSession, route } from "@/lib/authz";
import { readPunch } from "@/lib/validators";
import { checkIn, isReplayedPunch, resolvePunchTime, serializeLog } from "@/lib/attendance";

export const POST = route(async (req) => {
  const session = await requireSession();
  const { location, clientId, occurredAt } = await readPunch(req);
  const replayed = await isReplayedPunch({ checkInClientId: clientId });
  const log = await checkIn(session.employeeId, location, resolvePunchTime(occurredAt, new Date()), clientId);
  const day = serializeLog(log);
  if (!replayed) {
    const mode = day.workMode === "OFFICE" ? "at the office" : "remotely";
    await logActivity(session, { action: "attendance.checked_in", target: { id: session.employeeId, name: session.name }, summary: `Checked in ${mode}` });
  }
  return NextResponse.json(day);
});
