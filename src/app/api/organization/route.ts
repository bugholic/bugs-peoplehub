import { NextResponse } from "next/server";
import { diffFields, logChanges } from "@/lib/activity";
import { describeWeekOff } from "@/lib/week-off";
import { MONTH_NAMES } from "@/lib/year-cycle";
import { dbUnscoped } from "@/lib/db";
import { readJson, requirePermission, requireSession, route } from "@/lib/authz";
import { ensureOrganization } from "@/lib/org";
import { rebalanceForCycleChange } from "@/lib/leave";
import { organizationSettingsSchema } from "@/lib/validators";

const select = { name: true, timeZone: true, weekOff: true, calendarEnabled: true, yearStartMonth: true, bannerUrl: true } as const;

const LOGGED_FIELDS = { timeZone: "Time zone", weekOff: "Weekly off", calendarEnabled: "Google Calendar card", yearStartMonth: "Year starts in" };
type Settings = { timeZone: string; weekOff: string; calendarEnabled: boolean; yearStartMonth: number };
const loggedView = (s: Settings) => ({ ...s, weekOff: describeWeekOff(s.weekOff), yearStartMonth: MONTH_NAMES[s.yearStartMonth - 1] });

/** Organization-wide settings. */
export const GET = route(async () => {
  const session = await requireSession();
  await ensureOrganization(session.organizationId);
  return NextResponse.json(await dbUnscoped.organization.findUniqueOrThrow({ where: { id: session.organizationId }, select }));
});

/**
 * Admins and HR (org.structure) set the organization time zone and week-off pattern (locations can override both),
 * whether employees may show their Google Calendar on the home screen, and the year cycle (yearStartMonth).
 *
 * Changing the year cycle re-keys every leave balance to the new cycles (src/lib/leave.ts#rebalanceForCycleChange)
 * and returns what it changed as `cycleChange`. If that fails, the old cycle is put back, so balances and the
 * setting never disagree.
 */
export const PATCH = route(async (req) => {
  const session = await requirePermission("org.structure");
  const body = organizationSettingsSchema.parse(await readJson(req));
  await ensureOrganization(session.organizationId);
  const where = { id: session.organizationId };
  const before = await dbUnscoped.organization.findUniqueOrThrow({ where, select });
  const updated = await dbUnscoped.organization.update({ where, data: body, select });

  const log = (after: Settings) =>
    logChanges(session, {
      action: "organization.settings_updated",
      summary: "Changed the organization settings",
      changes: diffFields(LOGGED_FIELDS, loggedView(before), loggedView(after)),
    });

  if (body.yearStartMonth === undefined || body.yearStartMonth === before.yearStartMonth) {
    await log(updated);
    return NextResponse.json(updated);
  }
  try {
    const cycleChange = await rebalanceForCycleChange(before.yearStartMonth, body.yearStartMonth, session.employeeId);
    await log(updated);
    return NextResponse.json({ ...updated, cycleChange });
  } catch (err) {
    await dbUnscoped.organization.update({ where, data: { yearStartMonth: before.yearStartMonth } });
    // Any other setting sent along with it stays saved.
    await log({ ...updated, yearStartMonth: before.yearStartMonth });
    throw err;
  }
});
