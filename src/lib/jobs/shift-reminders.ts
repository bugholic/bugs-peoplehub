import { db } from "../db";
import { notify } from "../notifications";
import { addDays, formatTime, isWeekend, parseIsoDate, toIsoDate, todayIso } from "../dates";
import { organizationTimeZone, organizationWeekOff } from "../timezone";
import { shiftWindow } from "../shifts";
import { holidaySet } from "../leave";

/**
 * Shift reminders: each active, signed-up employee is notified (in-app + email, via notify())
 * 30 minutes before their shift starts and 30 minutes before it ends.
 *
 * Meant to run every few minutes (vercel.json → /api/cron/shift-reminders). A reminder is due
 * when the boundary falls in (now, now + 30 min], so a late or skipped tick still sends it
 * (a little closer to the boundary) instead of dropping it; the notification's `link` carries
 * `shift=<kind>-<date>` which makes it once per person per shift boundary, however often the job runs.
 * Skipped: weekends/holidays at the employee's location, and days covered by approved leave.
 */

export const REMINDER_LEAD_MINUTES = 30;
const MINUTE = 60_000;
const MY_ATTENDANCE = "/attendance?tab=My+attendance";

type Kind = "start" | "end";

export const reminderLink = (kind: Kind, date: string) => `${MY_ATTENDANCE}&shift=${kind}-${date}`;

/** True when `boundary` is within the next `REMINDER_LEAD_MINUTES` (and not yet passed). */
export const reminderDue = (boundary: Date, now: Date) => {
  const ahead = boundary.getTime() - now.getTime();
  return ahead > 0 && ahead <= REMINDER_LEAD_MINUTES * MINUTE;
};

function memo<T>(fn: (key: string) => Promise<T>) {
  const cache = new Map<string, Promise<T>>();
  return (key: string) => {
    if (!cache.has(key)) cache.set(key, fn(key));
    return cache.get(key)!;
  };
}

type Due = { employeeId: string; kind: Kind; date: string; boundary: Date; tz: string; shiftName: string };

export async function sendShiftReminders(now = new Date()): Promise<{ starting: number; ending: number }> {
  const [employees, defaultShift, orgTz, orgWeekOff] = await Promise.all([
    db.employee.findMany({
      where: { status: "ACTIVE", clerkUserId: { not: null } },
      select: { id: true, locationId: true, shift: true, location: { select: { timeZone: true, weekOff: true } } },
    }),
    db.shift.findFirst({ where: { isDefault: true } }),
    organizationTimeZone(),
    organizationWeekOff(),
  ]);
  const holidaysAround = memo(async (key: string) => {
    const [locationId, today] = key.split("|");
    const t = parseIsoDate(today);
    return holidaySet(locationId || null, addDays(t, -1), addDays(t, 1));
  });

  const due: Due[] = [];
  for (const e of employees) {
    const shift = e.shift ?? defaultShift;
    if (!shift) continue;
    const tz = e.location?.timeZone ?? orgTz;
    const weekOff = e.location?.weekOff ?? orgWeekOff;
    const today = todayIso(now, tz);
    const holidays = await holidaysAround(`${e.locationId ?? ""}|${today}`);
    // Yesterday's shift can still be running (overnight); tomorrow's can start within 30 min of midnight.
    for (const offset of [-1, 0, 1]) {
      const day = addDays(parseIsoDate(today), offset);
      const date = toIsoDate(day);
      if (isWeekend(day, weekOff) || holidays.has(date)) continue;
      const { start, end } = shiftWindow(shift, date, tz);
      if (reminderDue(start, now)) due.push({ employeeId: e.id, kind: "start", date, boundary: start, tz, shiftName: shift.name });
      if (reminderDue(end, now)) due.push({ employeeId: e.id, kind: "end", date, boundary: end, tz, shiftName: shift.name });
    }
  }
  if (due.length === 0) return { starting: 0, ending: 0 };

  const ids = [...new Set(due.map((d) => d.employeeId))];
  const dates = [...new Set(due.map((d) => d.date))].sort();
  const [leaves, sent] = await Promise.all([
    db.leaveRequest.findMany({
      where: {
        employeeId: { in: ids },
        status: "APPROVED",
        fromDate: { lte: parseIsoDate(dates[dates.length - 1]) },
        toDate: { gte: parseIsoDate(dates[0]) },
      },
      select: { employeeId: true, fromDate: true, toDate: true },
    }),
    db.notification.findMany({
      where: { type: { in: ["SHIFT_STARTING", "SHIFT_ENDING"] }, recipientId: { in: ids }, link: { in: due.map((d) => reminderLink(d.kind, d.date)) } },
      select: { recipientId: true, link: true },
    }),
  ]);
  const already = new Set(sent.map((n) => `${n.recipientId}|${n.link}`));

  const count = { starting: 0, ending: 0 };
  for (const d of due) {
    const link = reminderLink(d.kind, d.date);
    if (already.has(`${d.employeeId}|${link}`)) continue;
    const onLeave = leaves.some((l) => l.employeeId === d.employeeId && toIsoDate(l.fromDate) <= d.date && toIsoDate(l.toDate) >= d.date);
    if (onLeave) continue;

    const at = formatTime(d.boundary, d.tz);
    const minutes = Math.max(1, Math.round((d.boundary.getTime() - now.getTime()) / MINUTE));
    const starting = d.kind === "start";
    const sentCount = await notify([d.employeeId], {
      type: starting ? "SHIFT_STARTING" : "SHIFT_ENDING",
      title: starting ? `Your shift starts in ${minutes} minutes` : `Your shift ends in ${minutes} minutes`,
      body: starting
        ? `${d.shiftName} starts at ${at}. Remember to check in.`
        : `${d.shiftName} ends at ${at}. Remember to check out.`,
      link,
    });
    if (starting) count.starting += sentCount;
    else count.ending += sentCount;
  }
  return count;
}
