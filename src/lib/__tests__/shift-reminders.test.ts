import { describe, expect, it } from "vitest";
import { reminderDue, reminderLink } from "../jobs/shift-reminders";

const at = (iso: string) => new Date(iso);

describe("reminderDue", () => {
  const boundary = at("2026-12-15T09:00:00Z");

  it("is due once the boundary is within 30 minutes", () => {
    expect(reminderDue(boundary, at("2026-12-15T08:30:00Z"))).toBe(true); // exactly 30 min
    expect(reminderDue(boundary, at("2026-12-15T08:45:00Z"))).toBe(true);
    expect(reminderDue(boundary, at("2026-12-15T08:59:00Z"))).toBe(true);
  });

  it("is not due earlier than 30 minutes, or once the boundary has passed", () => {
    expect(reminderDue(boundary, at("2026-12-15T08:29:00Z"))).toBe(false);
    expect(reminderDue(boundary, at("2026-12-15T09:00:00Z"))).toBe(false);
    expect(reminderDue(boundary, at("2026-12-15T09:05:00Z"))).toBe(false);
  });
});

describe("reminderLink", () => {
  it("is unique per kind and date, so a repeat run can dedupe on it", () => {
    expect(reminderLink("start", "2026-12-15")).toBe("/attendance?tab=My+attendance&shift=start-2026-12-15");
    expect(reminderLink("end", "2026-12-15")).not.toBe(reminderLink("start", "2026-12-15"));
  });
});
