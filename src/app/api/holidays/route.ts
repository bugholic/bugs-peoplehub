import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { z } from "zod";
import { db } from "@/lib/db";
import { assertRefsInOrg } from "@/lib/refs";
import { requireSession, requirePermission, route, readJson } from "@/lib/authz";
import { holidaySchema, parseQuery } from "@/lib/validators";
import { formatDate, toIsoDate } from "@/lib/dates";
import { currentCycleYear, organizationYearStart } from "@/lib/timezone";
import { cycleBounds, cycleLabel, cycleRange } from "@/lib/year-cycle";

const query = z.object({
  // Cycle year (src/lib/year-cycle.ts): the year the organization's cycle starts in. Default: the current cycle.
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  locationId: z.string().min(1).optional(),
});

function serialize<T extends { date: Date }>(h: T) {
  return { ...h, date: toIsoDate(h.date) };
}

/** Holidays in one cycle of the organization's year (January-December by default, or e.g. April-March). */
export const GET = route(async (req) => {
  await requireSession();
  const q = parseQuery(query, req);
  const [startMonth, current] = await Promise.all([organizationYearStart(), currentCycleYear()]);
  const year = q.year ?? current;
  const holidays = await db.holiday.findMany({
    where: {
      date: cycleBounds(year, startMonth),
      ...(q.locationId ? { OR: [{ locationId: null }, { locationId: q.locationId }] } : {}),
    },
    include: { location: { select: { id: true, name: true } } },
    orderBy: { date: "asc" },
  });
  return NextResponse.json({
    year,
    cycle: { startMonth, label: cycleLabel(year, startMonth), ...cycleRange(year, startMonth), current },
    items: holidays.map(serialize),
  });
});

export const POST = route(async (req) => {
  const session = await requirePermission("holidays.manage");
  const body = holidaySchema.parse(await readJson(req));
  await assertRefsInOrg({ locationId: body.locationId });
  const holiday = await db.holiday.create({
    data: { date: new Date(`${body.date}T00:00:00Z`), name: body.name, locationId: body.locationId },
  });
  await logActivity(session, { action: "leave.holiday_created", target: holiday, summary: `Added the holiday ${holiday.name} on ${formatDate(body.date)}` });
  return NextResponse.json(serialize(holiday), { status: 201 });
});
