import { db, runAsOrganization } from "../db";
import { employeesWithPermission } from "../access-roles";
import { notify } from "../notifications";
import { todayIso } from "../dates";
import { organizationTimeZone } from "../timezone";

/**
 * Daily reminder for people who can post announcements: today's birthdays and work
 * anniversaries in the organization's time zone. One digest per recipient, with a 20-hour
 * cooldown so a re-run or a second cron does not duplicate it.
 */

const HOUR = 3_600_000;

/** Whether an annual month/day falls on `today`, clamping Feb 29 to Feb 28 in non-leap years. */
function observedOn(date: Date, year: number, month: number, day: number): boolean {
  if (date.getUTCMonth() + 1 !== month) return false;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.min(date.getUTCDate(), lastDay) === day;
}

export function celebrationDigest(
  birthdays: string[],
  anniversaries: { name: string; years: number }[],
): { title: string; body: string } | null {
  const total = birthdays.length + anniversaries.length;
  if (total === 0) return null;
  const parts = [
    birthdays.length ? `Birthday: ${birthdays.join(", ")}` : null,
    anniversaries.length
      ? `Work anniversary: ${anniversaries.map((a) => `${a.name} (${a.years} ${a.years === 1 ? "year" : "years"})`).join(", ")}`
      : null,
  ].filter((part): part is string => part !== null);
  return {
    title: `${total} celebration${total === 1 ? "" : "s"} today`,
    body: `${parts.join(". ")}.`,
  };
}

export async function remindTodaysEvents(organizationId: string, now = new Date()): Promise<number> {
  return runAsOrganization(organizationId, async () => {
    const tz = await organizationTimeZone(organizationId);
    const today = todayIso(now, tz);
    const [, month, day] = today.split("-").map(Number);
    const year = Number(today.slice(0, 4));

    const employees = await db.employee.findMany({
      where: { status: "ACTIVE" },
      select: {
        firstName: true,
        lastName: true,
        joinDate: true,
        profile: { select: { dateOfBirth: true } },
      },
    });
    const birthdays: string[] = [];
    const anniversaries: { name: string; years: number }[] = [];
    for (const e of employees) {
      const name = `${e.firstName} ${e.lastName}`.trim();
      const dob = e.profile?.dateOfBirth;
      if (dob && observedOn(dob, year, month, day)) birthdays.push(name);
      if (observedOn(e.joinDate, year, month, day)) {
        const years = year - e.joinDate.getUTCFullYear();
        if (years > 0) anniversaries.push({ name, years });
      }
    }

    const digest = celebrationDigest(birthdays, anniversaries);
    if (!digest) return 0;

    const [recipients, recent] = await Promise.all([
      employeesWithPermission(organizationId, "events.post"),
      db.notification.findMany({
        where: { type: "EVENT_REMINDER", createdAt: { gte: new Date(now.getTime() - 20 * HOUR) } },
        select: { recipientId: true },
      }),
    ]);
    const skip = new Set(recent.map((n) => n.recipientId));
    const targets = recipients.filter((id) => !skip.has(id));
    if (targets.length === 0) return 0;
    return notify(targets, { type: "EVENT_REMINDER", ...digest, link: "/events" });
  });
}
