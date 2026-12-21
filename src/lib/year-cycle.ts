/**
 * Company year cycle (Organization.yearStartMonth): the 12 months that leave balances, proration,
 * carry-forward and holiday lists are counted over. Some companies use January-December, others
 * April-March (Indian financial year), and so on.
 *
 * A cycle is identified by the calendar year it STARTS in: with an April start, cycle 2026 runs
 * 1 Apr 2026 - 31 Mar 2027 and is labelled "2026–27". With the default January start, cycle 2026 is
 * the calendar year 2026, labelled "2026", so organizations that never change it behave as before.
 * LeaveBalance.year / LeaveBalanceAdjustment.year store this cycle year.
 *
 * Pure and client-safe. Server code passes the organization's start month explicitly; in the
 * browser, <YearCycleScope> sets it as the default (like setDisplayTimeZone in ./dates).
 */

export const DEFAULT_YEAR_START_MONTH = 1;

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export function isValidStartMonth(m: unknown): m is number {
  return typeof m === "number" && Number.isInteger(m) && m >= 1 && m <= 12;
}

let displayStart: number | null = null;
/** Browser only: the signed-in organization's start month becomes the default for the helpers below. */
export function setDisplayYearStart(startMonth: number) {
  if (typeof window !== "undefined" && isValidStartMonth(startMonth)) displayStart = startMonth;
}
const defaultStart = () => displayStart ?? DEFAULT_YEAR_START_MONTH;
/** The start month the helpers use when none is passed: the organization's in the browser, January on the server. */
export const displayYearStart = defaultStart;

const pad = (n: number) => String(n).padStart(2, "0");

/** [year, month 1-12, day] of an ISO date (YYYY-MM-DD...) or of a Date's UTC calendar date (how @db.Date values arrive). */
function parts(date: string | Date): [number, number, number] {
  if (typeof date === "string") return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
  return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()];
}

/** The cycle a date falls in: with an April start, 2027-02-10 is in cycle 2026. */
export function cycleYearOf(date: string | Date, startMonth: number = defaultStart()): number {
  const [y, m] = parts(date);
  return m >= startMonth ? y : y - 1;
}

/** First and last day (ISO) of a cycle. */
export function cycleRange(year: number, startMonth: number = defaultStart()): { from: string; to: string } {
  const last = new Date(Date.UTC(year + 1, startMonth - 1, 0)); // day 0 of the next cycle's first month
  return { from: `${year}-${pad(startMonth)}-01`, to: `${last.getUTCFullYear()}-${pad(last.getUTCMonth() + 1)}-${pad(last.getUTCDate())}` };
}

/** First and last day of a cycle as UTC-midnight Dates, for Prisma filters on @db.Date columns. */
export function cycleBounds(year: number, startMonth: number = defaultStart()): { gte: Date; lte: Date } {
  const { from, to } = cycleRange(year, startMonth);
  return { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) };
}

/** "2026" for a January start, "2026–27" otherwise. */
export function cycleLabel(year: number, startMonth: number = defaultStart()): string {
  return startMonth === 1 ? String(year) : `${year}–${pad((year + 1) % 100)}`;
}

/** "January – December", "April – March". */
export function cycleName(startMonth: number = defaultStart()): string {
  return `${MONTH_NAMES[startMonth - 1]} – ${MONTH_NAMES[(startMonth + 10) % 12]}`;
}

/**
 * Whole months of the cycle left from a join date, counting the join month when the join is on or
 * before the 15th (12 for a join on the cycle's first day). Used to prorate the join-cycle grant.
 */
export function monthsLeftInCycle(joinDate: string | Date, startMonth: number = defaultStart()): number {
  const [, m, d] = parts(joinDate);
  const monthIndex = (m - startMonth + 12) % 12; // 0 = the cycle's first month
  return 12 - monthIndex - (d > 15 ? 1 : 0);
}
