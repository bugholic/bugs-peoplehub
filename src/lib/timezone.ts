import { cache } from "react";
import { db, dbUnscoped, currentOrganizationId } from "./db";
import { APP_TZ, todayIso } from "./dates";
import { DEFAULT_WEEK_OFF } from "./week-off";
import { DEFAULT_YEAR_START_MONTH, cycleYearOf } from "./year-cycle";
import { memo } from "./request-memo";

export { isValidTimeZone } from "./dates";

/**
 * Time zones (docs/TODO.md T15). "Today", punch dates, shift windows, regularization times
 * and the times shown to a person all use *their* zone: their location's `timeZone` if set,
 * else the organization's (`Organization.timeZone`, default Asia/Kolkata).
 */

export type OrganizationSettings = {
  timeZone: string | null;
  weekOff: string | null;
  yearStartMonth: number | null;
  roleDefaults: unknown;
};

// One organization row read per request (cached in RSC via React cache, and within an API
// request via memo()): time zone, week-off, year cycle and role defaults are all on it.
const orgSettings = cache((organizationId: string) =>
  memo(`organization-settings:${organizationId}`, async (): Promise<OrganizationSettings> => {
    const org = await dbUnscoped.organization.findUnique({
      where: { id: organizationId },
      select: { timeZone: true, weekOff: true, yearStartMonth: true, roleDefaults: true },
    });
    return {
      timeZone: org?.timeZone ?? null,
      weekOff: org?.weekOff ?? null,
      yearStartMonth: org?.yearStartMonth ?? null,
      roleDefaults: org?.roleDefaults ?? null,
    };
  }),
);

/** The active (or given) organization's settings, read once per request. */
export async function organizationSettings(organizationId?: string): Promise<OrganizationSettings> {
  const id = organizationId ?? (await currentOrganizationId());
  return orgSettings(id);
}

/** The active organization's zone. */
export async function organizationTimeZone(organizationId?: string): Promise<string> {
  return (await organizationSettings(organizationId)).timeZone ?? APP_TZ;
}

/** An employee's zone: their location's override, else the organization's. */
export function employeeTimeZone(employeeId: string): Promise<string> {
  return employeeTimeZoneById(employeeId);
}

const employeeTimeZoneById = cache((employeeId: string) =>
  memo(`employee-timezone:${employeeId}`, async () => {
    const e = await db.employee.findUnique({ where: { id: employeeId }, select: { location: { select: { timeZone: true } } } });
    return e?.location?.timeZone ?? (await organizationTimeZone());
  }),
);

/**
 * Week-off pattern (docs/TODO.md T14) for people at a location: its override, else the
 * organization's (`Organization.weekOff`, default Sat + Sun). See src/lib/week-off.ts.
 */
export async function organizationWeekOff(organizationId?: string): Promise<string> {
  return (await organizationSettings(organizationId)).weekOff ?? DEFAULT_WEEK_OFF;
}

/** First month (1-12) of the active organization's year cycle (src/lib/year-cycle.ts); 1 = January-December. */
export async function organizationYearStart(organizationId?: string): Promise<number> {
  return (await organizationSettings(organizationId)).yearStartMonth ?? DEFAULT_YEAR_START_MONTH;
}

/** The cycle year today falls in, for the active organization (in its time zone). */
export async function currentCycleYear(organizationId?: string): Promise<number> {
  const settings = await organizationSettings(organizationId);
  return cycleYearOf(todayIso(new Date(), settings.timeZone ?? APP_TZ), settings.yearStartMonth ?? DEFAULT_YEAR_START_MONTH);
}

export async function locationWeekOff(locationId: string | null): Promise<string> {
  return locationId ? locationWeekOffById(locationId) : organizationWeekOff();
}

const locationWeekOffById = cache((locationId: string) =>
  memo(`location-week-off:${locationId}`, async () => {
    const loc = await db.location.findUnique({ where: { id: locationId }, select: { weekOff: true } });
    return loc?.weekOff ?? (await organizationWeekOff());
  }),
);

export async function employeeWeekOff(employeeId: string): Promise<string> {
  return employeeWeekOffById(employeeId);
}

const employeeWeekOffById = cache((employeeId: string) =>
  memo(`employee-week-off:${employeeId}`, async () => {
    const e = await db.employee.findUnique({ where: { id: employeeId }, select: { location: { select: { weekOff: true } } } });
    return e?.location?.weekOff ?? (await organizationWeekOff());
  }),
);
