import { describe, expect, it } from "vitest";
import { cycleBounds, cycleLabel, cycleName, cycleRange, cycleYearOf, isValidStartMonth, monthsLeftInCycle } from "@/lib/year-cycle";
import { grantForYear } from "@/lib/leave";
import { parseIsoDate } from "@/lib/dates";

const d = parseIsoDate;

describe("year cycle", () => {
  it("is the calendar year with a January start", () => {
    expect(cycleYearOf("2026-01-01", 1)).toBe(2026);
    expect(cycleYearOf("2026-12-31", 1)).toBe(2026);
    expect(cycleRange(2026, 1)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(cycleLabel(2026, 1)).toBe("2026");
    expect(cycleName(1)).toBe("January – December");
  });

  it("is named by the year it starts in with an April start", () => {
    expect(cycleYearOf("2026-03-31", 4)).toBe(2025);
    expect(cycleYearOf("2026-04-01", 4)).toBe(2026);
    expect(cycleYearOf("2027-02-10", 4)).toBe(2026);
    expect(cycleYearOf(d("2026-12-15"), 4)).toBe(2026); // @db.Date values arrive as UTC midnight
    expect(cycleRange(2026, 4)).toEqual({ from: "2026-04-01", to: "2027-03-31" });
    expect(cycleLabel(2026, 4)).toBe("2026–27");
    expect(cycleLabel(2099, 4)).toBe("2099–00");
    expect(cycleName(4)).toBe("April – March");
  });

  it("ends on the right day for any start month, leap years included", () => {
    expect(cycleRange(2027, 3).to).toBe("2028-02-29");
    expect(cycleRange(2026, 3).to).toBe("2027-02-28");
    expect(cycleRange(2026, 12)).toEqual({ from: "2026-12-01", to: "2027-11-30" });
    expect(cycleBounds(2026, 4)).toEqual({ gte: new Date("2026-04-01T00:00:00Z"), lte: new Date("2027-03-31T00:00:00Z") });
  });

  it("counts months left from the join date to the end of the cycle", () => {
    expect(monthsLeftInCycle("2026-04-01", 4)).toBe(12);
    expect(monthsLeftInCycle("2026-12-15", 4)).toBe(4); // Dec, Jan, Feb, Mar
    expect(monthsLeftInCycle("2026-12-16", 4)).toBe(3); // after the 15th: Jan, Feb, Mar
    expect(monthsLeftInCycle("2027-03-10", 4)).toBe(1);
    expect(monthsLeftInCycle("2026-11-15", 1)).toBe(2);
  });

  it("validates start months", () => {
    expect(isValidStartMonth(1)).toBe(true);
    expect(isValidStartMonth(12)).toBe(true);
    expect(isValidStartMonth(0)).toBe(false);
    expect(isValidStartMonth(13)).toBe(false);
    expect(isValidStartMonth(4.5)).toBe(false);
  });
});

describe("grantForYear with an April-March cycle", () => {
  it("prorates the joining cycle by months left until March", () => {
    expect(grantForYear(12, 2026, d("2026-12-15"), 4)).toBe(4);
    expect(grantForYear(12, 2026, d("2026-04-01"), 4)).toBe(12);
    expect(grantForYear(6, 2026, d("2026-12-15"), 4)).toBe(2);
  });

  it("puts a January-March join in the cycle that started the previous April", () => {
    expect(grantForYear(12, 2025, d("2026-02-01"), 4)).toBe(2); // Feb + Mar 2026
    expect(grantForYear(12, 2026, d("2026-02-01"), 4)).toBe(12);
    expect(grantForYear(12, 2024, d("2026-02-01"), 4)).toBe(0);
  });

  it("keeps calendar-year behaviour by default", () => {
    expect(grantForYear(12, 2026, d("2026-12-15"))).toBe(1);
    expect(grantForYear(12, 2026, d("2026-12-15"), 1)).toBe(1);
  });
});
