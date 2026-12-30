import { describe, expect, it } from "vitest";
import { MAX_PARTS, initialParts, partsTotal } from "../leave-parts";

const balances = [
  { leaveTypeId: "cl", available: 8 },
  { leaveTypeId: "sl", available: 0 },
  { leaveTypeId: "wfh", available: 10 },
  { leaveTypeId: "lop", available: null },
];
const ids = balances.map((b) => b.leaveTypeId);
const preview = (days: number, suggestion: { leaveTypeId: string; days: number }[] | null = null, b = balances) => ({
  days,
  suggestion: suggestion && { parts: suggestion },
  balances: b,
});

describe("initialParts", () => {
  it("splits a request one type could cover, skipping types with nothing left", () => {
    expect(initialParts(preview(5), "cl", ids)).toEqual([
      { leaveTypeId: "cl", days: "4" },
      { leaveTypeId: "wfh", days: "1" },
    ]);
  });
  it("starts from an unpaid type, which has no balance to cap it", () => {
    expect(initialParts(preview(3), "lop", ids)).toEqual([
      { leaveTypeId: "lop", days: "2" },
      { leaveTypeId: "cl", days: "1" },
    ]);
  });
  it("uses the server's suggestion when the chosen type falls short, up to the API's limit", () => {
    const parts = [{ leaveTypeId: "cl", days: 8 }, { leaveTypeId: "wfh", days: 4 }];
    expect(initialParts(preview(12, parts), "cl", ids)).toEqual([
      { leaveTypeId: "cl", days: "8" },
      { leaveTypeId: "wfh", days: "4" },
    ]);
    const many = Array.from({ length: 7 }, (_, i) => ({ leaveTypeId: `t${i}`, days: 1 }));
    expect(initialParts(preview(7, many), "t0", ids)).toHaveLength(MAX_PARTS);
  });
  it("leaves the chosen type blank when it has no whole day left", () => {
    // The server suggests one other type for everything, which isn't a split.
    expect(initialParts(preview(3, [{ leaveTypeId: "cl", days: 3 }]), "sl", ids)).toEqual([
      { leaveTypeId: "sl", days: "" },
      { leaveTypeId: "cl", days: "3" },
    ]);
  });
  it("opens with a blank second row for a single day or without a preview", () => {
    const rows = [{ leaveTypeId: "cl", days: "1" }, { leaveTypeId: "wfh", days: "" }];
    expect(initialParts(preview(1), "cl", ids)).toEqual(rows);
    expect(initialParts(null, "cl", ["cl", "wfh"])).toEqual(rows);
  });
});

it("partsTotal counts blank rows as zero", () => {
  expect(partsTotal([{ leaveTypeId: "cl", days: "4" }, { leaveTypeId: "wfh", days: "" }])).toBe(4);
});
