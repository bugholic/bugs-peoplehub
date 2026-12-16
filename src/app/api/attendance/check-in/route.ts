import { NextResponse } from "next/server";
import { requireSession, route } from "@/lib/authz";
import { readPunch } from "@/lib/validators";
import { checkIn, resolvePunchTime, serializeLog } from "@/lib/attendance";

export const POST = route(async (req) => {
  const session = await requireSession();
  const { location, clientId, occurredAt } = await readPunch(req);
  const log = await checkIn(session.employeeId, location, resolvePunchTime(occurredAt, new Date()), clientId);
  return NextResponse.json(serializeLog(log));
});
