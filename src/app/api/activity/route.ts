import { NextResponse } from "next/server";
import { requireSession, route } from "@/lib/authz";
import { listActivity } from "@/lib/activity";
import { addDays, parseIsoDate, toIsoDate, zonedTimeToUtc } from "@/lib/dates";
import { employeeTimeZone } from "@/lib/timezone";
import { activityListQuery, parseQuery } from "@/lib/validators";

/**
 * The organization's activity log, newest first. Organization admins only, like role management:
 * it shows everyone's actions. `from` / `to` are whole days in the viewer's time zone, the one times are shown in.
 */
export const GET = route(async (req) => {
  const session = await requireSession("ADMIN");
  const { from, to, ...query } = parseQuery(activityListQuery, req);
  const tz = await employeeTimeZone(session.employeeId);
  return NextResponse.json(
    await listActivity({
      ...query,
      from: from ? zonedTimeToUtc(from, "00:00", tz) : undefined,
      to: to ? zonedTimeToUtc(toIsoDate(addDays(parseIsoDate(to), 1)), "00:00", tz) : undefined,
    }),
  );
});
