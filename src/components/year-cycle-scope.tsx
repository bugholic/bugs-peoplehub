"use client";

import { setDisplayYearStart } from "@/lib/year-cycle";

/**
 * Makes the organization's year cycle (Organization.yearStartMonth) the default for cycleYearOf /
 * cycleLabel / cycleRange in the browser. Rendered before the page in the app layout and set during
 * render (idempotent), like <TimeZoneScope>.
 */
export function YearCycleScope({ startMonth }: { startMonth: number }) {
  setDisplayYearStart(startMonth);
  return null;
}
