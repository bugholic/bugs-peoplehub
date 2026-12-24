import type { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { resolveApprover } from "./approvals";
import { badRequest, conflict, notFound } from "./errors";
import { addDays, eachDay, isWeekend, monthRange, parseIsoDate, toIsoDate, todayIso, zonedTimeToUtc } from "./dates";
import { FLAG_HISTORY, locationFlags, matchOffice } from "./geo";
import { holidaySet } from "./leave";
import { metricsForLog, shiftContext, type Credit } from "./shifts";
import { employeeTimeZone, organizationTimeZone, organizationWeekOff } from "./timezone";

export type PunchLocation = { latitude: number; longitude: number; accuracy?: number };

export type DayStatus = "PRESENT" | "HALF_DAY" | "ABSENT" | "LEAVE" | "HALF_DAY_LEAVE" | "HOLIDAY" | "WEEKEND" | "UPCOMING";

// ---------- Pure rules (unit tested) ----------

export function workedMinutes(checkIn: Date, checkOut: Date): number {
  return Math.max(0, Math.round((checkOut.getTime() - checkIn.getTime()) / 60000));
}

export type DayInputs = {
  date: string;
  today: string;
  hasLog: boolean;
  holiday: boolean;
  /** Week-off pattern for the employee (src/lib/week-off.ts); default Sat + Sun. */
  weekOff?: string;
  leave: "FULL" | "HALF" | null;
  /** Shift credit for the worked time (src/lib/shifts.ts); null = no shift rules or not computed. */
  credit?: Credit | null;
};

/**
 * Status shown for a calendar day. Precedence matches what an HR admin expects:
 * a check-in always counts as presence (half-day leave keeps its label), then
 * leave, holiday and weekend, then future days, and finally absence.
 */
export function deriveDayStatus({ date, today, hasLog, holiday, weekOff, leave, credit = null }: DayInputs): DayStatus {
  if (hasLog) {
    if (leave === "HALF") return "HALF_DAY_LEAVE";
    // Under a shift, a finished working day needs the full-day (or half-day) minimum hours.
    // Today is still in progress, and leave/holiday/weekend days have no minimum.
    if (credit && date < today && !leave && !holiday) {
      if (credit === "HALF") return "HALF_DAY";
      if (credit === "SHORT") return "ABSENT";
    }
    return "PRESENT";
  }
  if (leave === "FULL") return "LEAVE";
  if (leave === "HALF") return "HALF_DAY_LEAVE";
  if (holiday) return "HOLIDAY";
  if (isWeekend(parseIsoDate(date), weekOff)) return "WEEKEND";
  if (date >= today) return "UPCOMING";
  return "ABSENT";
}

export type SessionMode = "OFFICE" | "REMOTE";
export type DayMode = SessionMode;

/** The day's shown mode: the latest session's mode, never a HYBRID mix. */
export function combineWorkMode(session: SessionMode): DayMode {
  return session;
}

/**
 * Final mode of a session: decided by the check-out location alone. Inside an office geofence
 * it is OFFICE; outside every geofence (or no fix) it is REMOTE, so HR gets a remote work request.
 */
export function resolveEndedSessionMode(checkedOutAtOffice: boolean): SessionMode {
  return checkedOutAtOffice ? "OFFICE" : "REMOTE";
}

/** Latest session's OFFICE/REMOTE (sessions oldest to newest); the stored mode only as a fallback. */
export function effectiveDayMode(stored: string | null | undefined, sessions: { workMode: string | null }[]): DayMode | null {
  for (let i = sessions.length - 1; i >= 0; i -= 1) {
    const mode = sessions[i].workMode;
    if (mode === "OFFICE" || mode === "REMOTE") return mode;
  }
  return stored === "OFFICE" || stored === "REMOTE" ? stored : null;
}

/** Phone clocks run a little fast; anything further ahead than this is rejected rather than clamped. */
const PUNCH_CLOCK_SKEW_MS = 5 * 60_000;
/** How long a punch can sit in the mobile outbox before the server refuses it (use a regularization instead). */
export const MAX_PUNCH_AGE_MS = 48 * 60 * 60_000;

/**
 * The instant a punch is recorded at. Online punches send no `occurredAt` and get server time; the mobile offline
 * outbox sends when the user actually tapped. The device clock is untrusted, so it must not be in the future
 * (small skew is clamped to server time) or older than MAX_PUNCH_AGE_MS.
 */
export function resolvePunchTime(occurredAt: Date | null, serverNow: Date): Date {
  if (!occurredAt) return serverNow;
  const ahead = occurredAt.getTime() - serverNow.getTime();
  if (ahead > PUNCH_CLOCK_SKEW_MS) throw badRequest("Punch time is in the future; check your device clock", "PUNCH_IN_FUTURE");
  if (ahead > 0) return serverNow;
  if (-ahead > MAX_PUNCH_AGE_MS) throw badRequest("This punch is too old to sync; file a regularization instead", "PUNCH_TOO_OLD");
  return occurredAt;
}

export function validateRegularization(date: string, today: string, checkIn: Date, checkOut: Date) {
  if (date > today) throw badRequest("You can't regularize a future date", "FUTURE_DATE");
  if (checkOut <= checkIn) throw badRequest("Check-out must be after check-in", "INVALID_TIMES");
  if (workedMinutes(checkIn, checkOut) > 24 * 60) throw badRequest("A single entry can't exceed 24 hours", "INVALID_TIMES");
}

// ---------- Data access ----------

const sessionInclude = {
  orderBy: { checkIn: "asc" },
  include: { officeLocation: { select: { id: true, name: true } } },
} satisfies Prisma.AttendanceLog$sessionsArgs;

const logInclude = {
  sessions: sessionInclude,
  remoteRequest: { select: { id: true, status: true } },
} satisfies Prisma.AttendanceLogInclude;

type LogWithRefs = Prisma.AttendanceLogGetPayload<{ include: typeof logInclude }>;
type SessionWithOffice = LogWithRefs["sessions"][number];

function serializeSession(s: SessionWithOffice) {
  return {
    id: s.id,
    checkIn: s.checkIn.toISOString(),
    checkOut: s.checkOut?.toISOString() ?? null,
    workMode: s.workMode,
    office: s.officeLocation,
  };
}

const openSession = (sessions: SessionWithOffice[]) => sessions.find((s) => !s.checkOut) ?? null;

export function serializeLog(log: LogWithRefs) {
  return {
    id: log.id,
    date: toIsoDate(log.date),
    checkIn: log.checkIn?.toISOString() ?? null,
    checkOut: log.checkOut?.toISOString() ?? null,
    workedMinutes: log.workedMinutes,
    workMode: effectiveDayMode(log.workMode, log.sessions),
    autoClosed: log.autoClosed,
    autoLogout: log.autoLogout,
    edited: log.edited,
    lateMinutes: log.lateMinutes,
    earlyExitMinutes: log.earlyExitMinutes,
    overtimeMinutes: log.overtimeMinutes,
    credit: log.credit,
    openSince: openSession(log.sessions)?.checkIn.toISOString() ?? null,
    sessions: log.sessions.map(serializeSession),
    remoteRequest: log.remoteRequest,
  };
}

/** Interactive transactions default to a 5s limit; a slow DB round trip (e.g. a cold serverless Postgres) can exceed it. */
const TX_OPTIONS = { timeout: 15_000 };

/** Serializes concurrent punches for one employee-day (e.g. a double-clicked button). */
async function lockLog(tx: Pick<Prisma.TransactionClient, "$queryRaw">, logId: string) {
  await tx.$queryRaw`SELECT id FROM "AttendanceLog" WHERE id = ${logId} FOR UPDATE`;
}

/** Locations with a configured geofence. */
async function officeGeofences() {
  const rows = await db.location.findMany({ where: { latitude: { not: null }, longitude: { not: null } } });
  return rows.map((l) => ({ id: l.id, name: l.name, latitude: l.latitude!, longitude: l.longitude!, radiusMeters: l.radiusMeters }));
}

/** The office geofence containing `location`, or null (outside all of them, or no location = remote). */
export async function matchOfficeAt(location: PunchLocation | null) {
  if (!location) return null;
  return matchOffice(location, await officeGeofences());
}

/** The day's log if this employee already recorded a punch with this client id, else null. */
async function replayedLog(employeeId: string, where: { checkInClientId: string | null } | { checkOutClientId: string | null }) {
  const [clientId] = Object.values(where);
  if (!clientId) return null;
  const hit = await db.attendanceSession.findFirst({
    where: { ...where, attendanceLog: { employeeId } },
    select: { attendanceLogId: true },
  });
  return hit ? db.attendanceLog.findUniqueOrThrow({ where: { id: hit.attendanceLogId }, include: logInclude }) : null;
}

/** Compares this fix with the employee's last few check-ins; see locationFlags() in geo.ts. */
async function spoofFlags(employeeId: string, location: PunchLocation | null, now: Date) {
  if (!location) return [];
  const prior = await db.attendanceSession.findMany({
    where: { attendanceLog: { employeeId }, checkInLatitude: { not: null }, checkInLongitude: { not: null } },
    orderBy: { checkIn: "desc" },
    take: FLAG_HISTORY,
    select: { checkIn: true, checkInLatitude: true, checkInLongitude: true, checkInAccuracy: true },
  });
  const history = prior.map((p) => ({ latitude: p.checkInLatitude!, longitude: p.checkInLongitude!, accuracy: p.checkInAccuracy, at: p.checkIn }));
  return locationFlags({ ...location, at: now }, history);
}

/**
 * Starts a work session. Allowed again after checking out, so a day can have several sessions.
 * Inside an office geofence the session is OFFICE; anywhere else, or with no location, it's REMOTE.
 */
/** True when this offline punch was already recorded, so the replay isn't a new activity. */
export async function isReplayedPunch(ref: { checkInClientId: string | null } | { checkOutClientId: string | null }): Promise<boolean> {
  if (Object.values(ref).every((v) => !v)) return false;
  return (await db.attendanceSession.count({ where: ref })) > 0;
}

export async function checkIn(employeeId: string, location: PunchLocation | null, now = new Date(), clientId: string | null = null) {
  // A replayed offline punch (same client id) returns the log as it is instead of failing with ALREADY_CHECKED_IN.
  const replay = await replayedLog(employeeId, { checkInClientId: clientId });
  if (replay) return replay;
  const tz = await employeeTimeZone(employeeId);
  const date = parseIsoDate(todayIso(now, tz));
  const office = await matchOfficeAt(location);
  const mode: SessionMode = office ? "OFFICE" : "REMOTE";
  const flags = await spoofFlags(employeeId, location, now);
  // Read outside the transaction: interactive transactions time out after 5s.
  const shift = await shiftContext(employeeId, date, date, tz);
  return db.$transaction(async (tx) => {
    const { id } = await tx.attendanceLog.upsert({
      where: { employeeId_date: { employeeId, date } },
      create: { employeeId, date, status: "PRESENT" },
      update: {},
      select: { id: true },
    });
    await lockLog(tx, id);
    const log = await tx.attendanceLog.findUniqueOrThrow({ where: { id }, include: logInclude });
    if (clientId && log.sessions.some((s) => s.checkInClientId === clientId)) return log;
    if (openSession(log.sessions)) throw conflict("You're already checked in", "ALREADY_CHECKED_IN");
    if (log.sessions.some((s) => s.checkIn >= now || (s.checkOut && s.checkOut > now))) {
      throw conflict("This punch is earlier than one already recorded for the day", "PUNCH_OUT_OF_ORDER");
    }

    await tx.attendanceSession.create({
      data: {
        attendanceLogId: id,
        checkInClientId: clientId,
        checkIn: now,
        workMode: mode,
        officeLocationId: office?.id ?? null,
        checkInLatitude: location?.latitude ?? null,
        checkInLongitude: location?.longitude ?? null,
        checkInAccuracy: location?.accuracy ?? null,
        locationFlags: flags,
      },
    });
    const firstIn = log.checkIn ?? now;
    const metrics = metricsForLog(shift, { ...log, checkIn: firstIn, sessions: [...log.sessions, { checkIn: now, checkOut: null }] });
    return tx.attendanceLog.update({
      where: { id },
      data: { checkIn: firstIn, checkOut: null, status: "PRESENT", workMode: combineWorkMode(mode), ...metrics },
      include: logInclude,
    });
  }, TX_OPTIONS);
}

/** A session still open from yesterday is closed by today’s check-out only if it started within this window. */
export const MAX_OVERNIGHT_MS = 16 * 60 * 60_000;

/**
 * Ends the open session and adds it to the day's worked time.
 * The check-out location is matched against the office geofences again: a check-out outside all
 * of them (or with no location) makes the session REMOTE. Ending a remote session raises the
 * day's remote work request for HR, or adds the time to it; a request HR already decided goes
 * back to PENDING so the new time gets reviewed too.
 */
export async function checkOut(employeeId: string, location: PunchLocation | null, now = new Date(), clientId: string | null = null) {
  const replay = await replayedLog(employeeId, { checkOutClientId: clientId });
  if (replay) return replay;
  const tz = await employeeTimeZone(employeeId);
  const today = parseIsoDate(todayIso(now, tz));
  const shift = await shiftContext(employeeId, addDays(today, -1), today, tz);
  // Read outside the transaction: interactive transactions time out after 5s.
  const checkOutOffice = await matchOfficeAt(location);
  return db.$transaction(async (tx) => {
    // Today’s open session, else one still open from yesterday that started recently enough
    // to be an overnight shift (an older one is a forgotten check-out, left for the auto-close job).
    const open = await tx.attendanceLog.findMany({
      where: { employeeId, date: { in: [today, addDays(today, -1)] }, sessions: { some: { checkOut: null } } },
      select: { id: true, date: true, sessions: { where: { checkOut: null }, select: { checkIn: true } } },
      orderBy: { date: "desc" },
    });
    const existing =
      open.find((l) => l.date.getTime() === today.getTime()) ??
      open.find((l) => l.sessions.some((s) => now.getTime() - s.checkIn.getTime() <= MAX_OVERNIGHT_MS)) ??
      null;
    if (existing) await lockLog(tx, existing.id);
    const date = existing?.date ?? today;
    const log = existing && (await tx.attendanceLog.findUniqueOrThrow({ where: { id: existing.id }, include: logInclude }));
    const session = log && openSession(log.sessions);
    if (!log || !session) throw conflict("You're not checked in", "NOT_CHECKED_IN");
    if (now < session.checkIn) throw conflict("This check-out is earlier than the check-in", "PUNCH_OUT_OF_ORDER");

    const minutes = workedMinutes(session.checkIn, now);
    const endedMode = resolveEndedSessionMode(!!checkOutOffice);
    await tx.attendanceSession.update({
      where: { id: session.id },
      data: {
        checkOut: now,
        checkOutClientId: clientId,
        checkOutLatitude: location?.latitude ?? null,
        checkOutLongitude: location?.longitude ?? null,
        checkOutAccuracy: location?.accuracy ?? null,
        workMode: endedMode,
      },
    });
    if (endedMode === "REMOTE") {
      if (!log.remoteRequest) {
        await tx.remoteWorkRequest.create({
          data: { employeeId, attendanceLogId: log.id, date, checkIn: session.checkIn, checkOut: now, remoteMinutes: minutes },
        });
      } else {
        await tx.remoteWorkRequest.update({
          where: { id: log.remoteRequest.id },
          data: {
            checkOut: now,
            remoteMinutes: { increment: minutes },
            status: "PENDING",
            approverId: null,
            decisionNote: null,
            decidedAt: null,
          },
        });
      }
    }
    const worked = log.workedMinutes + minutes;
    const sessions = log.sessions.map((x) => (x.id === session.id ? { ...x, checkOut: now, workMode: endedMode } : x));
    const metrics = metricsForLog(shift, { ...log, workedMinutes: worked, sessions });
    return tx.attendanceLog.update({
      where: { id: log.id },
      data: { checkOut: now, workedMinutes: worked, workMode: combineWorkMode(endedMode), ...metrics },
      include: logInclude,
    });
  }, TX_OPTIONS);
}

export const remoteRequestInclude = {
  employee: { select: { id: true, firstName: true, lastName: true, empCode: true } },
  approver: { select: { id: true, firstName: true, lastName: true } },
  attendanceLog: {
    select: {
      sessions: {
        where: { workMode: "REMOTE" },
        orderBy: { checkIn: "asc" },
        take: 1,
        select: { checkInLatitude: true, checkInLongitude: true, locationFlags: true },
      },
    },
  },
} satisfies Prisma.RemoteWorkRequestInclude;

export function serializeRemoteRequest(r: Prisma.RemoteWorkRequestGetPayload<{ include: typeof remoteRequestInclude }>) {
  return {
    id: r.id,
    employee: { id: r.employee.id, name: `${r.employee.firstName} ${r.employee.lastName}`, empCode: r.employee.empCode },
    date: toIsoDate(r.date),
    checkIn: r.checkIn.toISOString(),
    checkOut: r.checkOut.toISOString(),
    workedMinutes: r.remoteMinutes,
    latitude: r.attendanceLog.sessions[0]?.checkInLatitude ?? null,
    longitude: r.attendanceLog.sessions[0]?.checkInLongitude ?? null,
    locationFlags: r.attendanceLog.sessions[0]?.locationFlags ?? [],
    status: r.status,
    approver: r.approver ? { id: r.approver.id, name: `${r.approver.firstName} ${r.approver.lastName}` } : null,
    decisionNote: r.decisionNote,
    decidedAt: r.decidedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function decideRemoteRequest(id: string, deciderId: string, approve: boolean, note?: string) {
  const r = await db.remoteWorkRequest.findUnique({ where: { id } });
  if (!r) throw notFound("Remote work request");
  if (r.status !== "PENDING") throw conflict(`Request is already ${r.status.toLowerCase()}`, "NOT_PENDING");
  // Guarded on PENDING so two HR admins deciding at once can't both win.
  const { count } = await db.remoteWorkRequest.updateMany({
    where: { id, status: "PENDING" },
    data: { status: approve ? "APPROVED" : "REJECTED", approverId: deciderId, decisionNote: note, decidedAt: new Date() },
  });
  if (count === 0) throw conflict("Request was just decided by someone else", "NOT_PENDING");
}

export async function getToday(employeeId: string, now = new Date()) {
  const date = parseIsoDate(todayIso(now, await employeeTimeZone(employeeId)));
  return db.attendanceLog.findUnique({ where: { employeeId_date: { employeeId, date } } });
}

const monthLeaveInclude = { leaveType: { select: { name: true } } } satisfies Prisma.LeaveRequestInclude;
type MonthLeave = Prisma.LeaveRequestGetPayload<{ include: typeof monthLeaveInclude }>;

function monthRows({
  start,
  end,
  today,
  weekOff,
  holidays,
  logs,
  leaves,
  includeFlags,
}: {
  start: Date;
  end: Date;
  today: string;
  weekOff: string;
  holidays: Set<string>;
  logs: LogWithRefs[];
  leaves: MonthLeave[];
  includeFlags: boolean;
}) {
  const leaveByDay = new Map<string, { kind: "FULL" | "HALF"; type: string }>();
  for (const l of leaves) {
    for (const d of eachDay(l.fromDate, l.toDate)) {
      leaveByDay.set(toIsoDate(d), { kind: l.dayPart === "FULL" ? "FULL" : "HALF", type: l.leaveType.name });
    }
  }
  const logByDay = new Map(logs.map((l) => [toIsoDate(l.date), l]));

  return eachDay(start, end).map((d) => {
    const iso = toIsoDate(d);
    const log = logByDay.get(iso);
    const leave = leaveByDay.get(iso) ?? null;
    return {
      date: iso,
      status: deriveDayStatus({
        date: iso,
        today,
        hasLog: !!log?.checkIn,
        holiday: holidays.has(iso),
        weekOff,
        leave: leave?.kind ?? null,
        credit: log && !openSession(log.sessions) ? log.credit : null,
      }),
      checkIn: log?.checkIn?.toISOString() ?? null,
      checkOut: log?.checkOut?.toISOString() ?? null,
      workedMinutes: log?.workedMinutes ?? 0,
      lateMinutes: log?.lateMinutes ?? 0,
      earlyExitMinutes: log?.earlyExitMinutes ?? 0,
      overtimeMinutes: log?.overtimeMinutes ?? 0,
      regularized: log?.regularized ?? false,
      autoClosed: log?.autoClosed ?? false,
      autoLogout: log?.autoLogout ?? false,
      edited: log?.edited ?? false,
      leaveType: leave?.type ?? null,
      workMode: effectiveDayMode(log?.workMode, log?.sessions ?? []),
      remoteStatus: log?.remoteRequest?.status ?? null,
      openSince: (log && openSession(log.sessions)?.checkIn.toISOString()) ?? null,
      sessions: log?.sessions.map(serializeSession) ?? [],
      // Only for someone reviewing another employee; the employee isn't shown their own flags.
      locationFlags: includeFlags ? [...new Set(log?.sessions.flatMap((x) => x.locationFlags) ?? [])] : [],
    };
  });
}

/** One row per day of the month, with derived status. */
export async function getMonth(employeeId: string, ym: string, opts: { includeFlags?: boolean } = {}) {
  const { start, end } = monthRange(ym);
  const employee = await db.employee.findUnique({
    where: { id: employeeId },
    select: { locationId: true, location: { select: { timeZone: true, weekOff: true } } },
  });
  if (!employee) throw notFound("Employee");
  const [logs, holidays, weekOff, leaves, timeZone] = await Promise.all([
    db.attendanceLog.findMany({
      where: { employeeId, date: { gte: start, lte: end } },
      include: logInclude,
    }),
    holidaySet(employee.locationId, start, end),
    employee.location?.weekOff ?? organizationWeekOff(),
    db.leaveRequest.findMany({
      where: { employeeId, status: "APPROVED", fromDate: { lte: end }, toDate: { gte: start } },
      include: monthLeaveInclude,
    }),
    employee.location?.timeZone ?? organizationTimeZone(),
  ]);
  return monthRows({
    start,
    end,
    today: todayIso(new Date(), timeZone),
    weekOff,
    holidays,
    logs,
    leaves,
    includeFlags: !!opts.includeFlags,
  });
}

/**
 * Summaries for many employees in one month in a fixed number of queries (the team report),
 * instead of one getMonth round of queries per employee.
 */
export async function getMonthSummaries(employeeIds: readonly string[], ym: string) {
  const { start, end } = monthRange(ym);
  const result = new Map<string, ReturnType<typeof summarize>>();
  if (employeeIds.length === 0) return result;
  const employees = await db.employee.findMany({
    where: { id: { in: [...employeeIds] } },
    select: { id: true, locationId: true, location: { select: { timeZone: true, weekOff: true } } },
  });
  if (employees.length === 0) return result;
  const ids = employees.map((e) => e.id);
  const locationIds = [...new Set(employees.map((e) => e.locationId).filter((id): id is string => !!id))];
  const [logs, leaves, holidayRows, orgTz, orgWeekOff] = await Promise.all([
    db.attendanceLog.findMany({ where: { employeeId: { in: ids }, date: { gte: start, lte: end } }, include: logInclude }),
    db.leaveRequest.findMany({
      where: { employeeId: { in: ids }, status: "APPROVED", fromDate: { lte: end }, toDate: { gte: start } },
      include: monthLeaveInclude,
    }),
    db.holiday.findMany({
      where: {
        date: { gte: start, lte: end },
        OR: [{ locationId: null }, ...(locationIds.length ? [{ locationId: { in: locationIds } }] : [])],
      },
      select: { date: true, locationId: true },
    }),
    organizationTimeZone(),
    organizationWeekOff(),
  ]);
  const logsByEmployee = new Map<string, LogWithRefs[]>();
  for (const log of logs) {
    const list = logsByEmployee.get(log.employeeId);
    if (list) list.push(log);
    else logsByEmployee.set(log.employeeId, [log]);
  }
  const leavesByEmployee = new Map<string, MonthLeave[]>();
  for (const leave of leaves) {
    const list = leavesByEmployee.get(leave.employeeId);
    if (list) list.push(leave);
    else leavesByEmployee.set(leave.employeeId, [leave]);
  }
  const globalHolidays = new Set<string>();
  const holidaysByLocation = new Map<string, Set<string>>();
  for (const h of holidayRows) {
    const iso = toIsoDate(h.date);
    if (!h.locationId) globalHolidays.add(iso);
    else {
      const set = holidaysByLocation.get(h.locationId);
      if (set) set.add(iso);
      else holidaysByLocation.set(h.locationId, new Set([iso]));
    }
  }
  const now = new Date();
  for (const e of employees) {
    const holidays = new Set<string>([
      ...globalHolidays,
      ...(e.locationId ? (holidaysByLocation.get(e.locationId) ?? []) : []),
    ]);
    const rows = monthRows({
      start,
      end,
      today: todayIso(now, e.location?.timeZone ?? orgTz),
      weekOff: e.location?.weekOff ?? orgWeekOff,
      holidays,
      logs: logsByEmployee.get(e.id) ?? [],
      leaves: leavesByEmployee.get(e.id) ?? [],
      includeFlags: false,
    });
    result.set(e.id, summarize(rows));
  }
  return result;
}

export function summarize(days: Awaited<ReturnType<typeof getMonth>>) {
  const count = (s: DayStatus) => days.filter((d) => d.status === s).length;
  const sum = (f: (d: (typeof days)[number]) => number) => days.reduce((a, d) => a + f(d), 0);
  return {
    present: count("PRESENT") + (count("HALF_DAY_LEAVE") + count("HALF_DAY")) * 0.5,
    absent: count("ABSENT") + count("HALF_DAY") * 0.5,
    leave: count("LEAVE") + count("HALF_DAY_LEAVE") * 0.5,
    holidays: count("HOLIDAY"),
    workedMinutes: sum((d) => d.workedMinutes),
    lateDays: days.filter((d) => d.lateMinutes > 0).length,
    earlyExitDays: days.filter((d) => d.earlyExitMinutes > 0).length,
    overtimeMinutes: sum((d) => d.overtimeMinutes),
  };
}

export type RegularizationInput = { date: string; checkIn: string; checkOut: string; reason: string };

export async function requestRegularization(employeeId: string, input: RegularizationInput) {
  // The times are wall-clock in the employee's own zone.
  const tz = await employeeTimeZone(employeeId);
  const inAt = zonedTimeToUtc(input.date, input.checkIn, tz);
  let outAt = zonedTimeToUtc(input.date, input.checkOut, tz);
  // An overnight shift ends on the next calendar day.
  if (outAt <= inAt) outAt = new Date(outAt.getTime() + 24 * 60 * 60000);
  validateRegularization(input.date, todayIso(new Date(), tz), inAt, outAt);

  const date = parseIsoDate(input.date);
  const pending = await db.regularizationRequest.findFirst({ where: { employeeId, date, status: "PENDING" } });
  if (pending) throw conflict("There's already a pending regularization for this date", "DUPLICATE");

  return db.regularizationRequest.create({
    data: {
      employeeId,
      date,
      checkIn: inAt,
      checkOut: outAt,
      reason: input.reason,
      approverId: await resolveApprover(employeeId, "attendance"),
    },
  });
}

export async function decideRegularization(id: string, deciderId: string, approve: boolean, note?: string) {
  const pre = await db.regularizationRequest.findUnique({ where: { id }, select: { employeeId: true, date: true } });
  if (!pre) throw notFound("Regularization request");
  const shift = approve ? await shiftContext(pre.employeeId, pre.date, pre.date, await employeeTimeZone(pre.employeeId)) : null;
  return db.$transaction(async (tx) => {
    const r = await tx.regularizationRequest.findUnique({ where: { id } });
    if (!r) throw notFound("Regularization request");
    if (r.status !== "PENDING") throw conflict(`Request is already ${r.status.toLowerCase()}`, "NOT_PENDING");
    if (approve) {
      const minutes = workedMinutes(r.checkIn, r.checkOut);
      // The corrected times replace the day's sessions with a single one.
      const session = { checkIn: r.checkIn, checkOut: r.checkOut };
      const metrics = metricsForLog(shift!, { date: r.date, checkIn: r.checkIn, workedMinutes: minutes, sessions: [session] });
      await tx.attendanceLog.upsert({
        where: { employeeId_date: { employeeId: r.employeeId, date: r.date } },
        create: {
          employeeId: r.employeeId,
          date: r.date,
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          workedMinutes: minutes,
          status: "PRESENT",
          regularized: true,
          ...metrics,
          sessions: { create: session },
        },
        update: {
          checkIn: r.checkIn,
          checkOut: r.checkOut,
          workedMinutes: minutes,
          status: "PRESENT",
          regularized: true,
          autoClosed: false,
          autoLogout: false,
          edited: false,
          workMode: null,
          ...metrics,
          sessions: { deleteMany: {}, create: session },
        },
      });
    }
    return tx.regularizationRequest.update({
      where: { id },
      data: { status: approve ? "APPROVED" : "REJECTED", approverId: deciderId, decisionNote: note, decidedAt: new Date() },
    });
  }, TX_OPTIONS);
}
