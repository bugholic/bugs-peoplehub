import { describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({ db: {}, dbUnscoped: {} }));
vi.mock("../timezone", () => ({ organizationTimeZone: async () => "UTC" }));

import { buildEventMonth, compareTags, isEventMonth } from "../events";

type Employee = Parameters<typeof buildEventMonth>[0][number];

const row = (overrides: Partial<Employee> & { id: string }): Employee =>
  ({
    firstName: "Test",
    lastName: "",
    photoUrl: null,
    joinDate: new Date("2020-01-15T00:00:00Z"),
    designation: null,
    profile: null,
    ...overrides,
  }) as Employee;

describe("buildEventMonth", () => {
  it("lists birthdays from the profile and anniversaries from the join date in the requested month", () => {
    const employees = [
      row({ id: "b", firstName: "Zara", profile: { dateOfBirth: new Date("1995-03-20T00:00:00Z") }, joinDate: new Date("2020-03-10T00:00:00Z") }),
      row({ id: "a", firstName: "Amit", profile: { dateOfBirth: new Date("1990-03-05T00:00:00Z") }, joinDate: new Date("2022-07-01T00:00:00Z") }),
      row({ id: "c", firstName: "Mia", profile: { dateOfBirth: new Date("1994-04-01T00:00:00Z") }, joinDate: new Date("2020-04-01T00:00:00Z") }),
    ];
    const { birthdays, anniversaries } = buildEventMonth(employees, "2026-03");
    expect(birthdays.map((b) => [b.name, b.date])).toEqual([
      ["Amit", "2026-03-05"],
      ["Zara", "2026-03-20"],
    ]);
    expect(anniversaries.map((a) => [a.name, a.date, a.years])).toEqual([["Zara", "2026-03-10", 6]]);
  });

  it("clamps a Feb 29 birthday to Feb 28 in a non-leap year and skips zero-year anniversaries", () => {
    const leap = row({ id: "l", firstName: "Leap", profile: { dateOfBirth: new Date("2000-02-29T00:00:00Z") } });
    expect(buildEventMonth([leap], "2025-02").birthdays[0].date).toBe("2025-02-28");
    expect(buildEventMonth([leap], "2028-02").birthdays[0].date).toBe("2028-02-29");

    const newJoiner = row({ id: "n", firstName: "New", joinDate: new Date("2026-02-10T00:00:00Z") });
    expect(buildEventMonth([newJoiner], "2026-02").anniversaries).toEqual([]);
    expect(buildEventMonth([newJoiner], "2027-02").anniversaries.map((a) => a.years)).toEqual([1]);
  });

  it("sorts default tags first, then custom tags alphabetically", () => {
    const tags = [
      { name: "Zeta", systemKey: null },
      { name: "Office", systemKey: "GENERAL" },
      { name: "Anniversary", systemKey: "ANNIVERSARY" },
      { name: "Alpha", systemKey: null },
      { name: "Birthday", systemKey: "BIRTHDAY" },
    ];
    expect([...tags].sort(compareTags).map((t) => t.name)).toEqual(["Birthday", "Anniversary", "Office", "Alpha", "Zeta"]);
  });

  it("validates YYYY-MM months", () => {
    expect(isEventMonth("2026-12")).toBe(true);
    expect(isEventMonth("2026-13")).toBe(false);
    expect(isEventMonth("2026-1")).toBe(false);
    expect(isEventMonth("2026-01-01")).toBe(false);
  });
});
