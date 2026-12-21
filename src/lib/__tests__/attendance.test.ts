import { describe, expect, it } from "vitest";
import { combineWorkMode, deriveDayStatus, effectiveDayMode, MAX_PUNCH_AGE_MS, resolveEndedSessionMode, resolvePunchTime, validateRegularization, workedMinutes } from "@/lib/attendance";
import { ApiError } from "@/lib/errors";

describe("combineWorkMode", () => {
  it("uses the session's mode", () => {
    expect(combineWorkMode("REMOTE")).toBe("REMOTE");
    expect(combineWorkMode("OFFICE")).toBe("OFFICE");
  });
});

describe("resolveEndedSessionMode", () => {
  it("is REMOTE when the check-out fix is outside every office geofence", () => {
    expect(resolveEndedSessionMode(false)).toBe("REMOTE");
  });

  it("is OFFICE when the check-out fix is inside an office geofence", () => {
    expect(resolveEndedSessionMode(true)).toBe("OFFICE");
  });
});

describe("effectiveDayMode", () => {
  it("follows the latest session instead of mixing office and remote", () => {
    expect(effectiveDayMode("OFFICE", [{ workMode: "OFFICE" }, { workMode: "REMOTE" }])).toBe("REMOTE");
    expect(effectiveDayMode("HYBRID", [{ workMode: "REMOTE" }, { workMode: "OFFICE" }])).toBe("OFFICE");
  });

  it("skips sessions without a mode and falls back to a non-hybrid stored mode", () => {
    expect(effectiveDayMode("HYBRID", [{ workMode: "OFFICE" }, { workMode: null }])).toBe("OFFICE");
    expect(effectiveDayMode("HYBRID", [])).toBeNull();
    expect(effectiveDayMode(null, [])).toBeNull();
    expect(effectiveDayMode("REMOTE", [])).toBe("REMOTE");
  });
});

describe("deriveDayStatus", () => {
  const base = { date: "2026-10-19", today: "2026-10-20", hasLog: false, holiday: false, leave: null as "FULL" | "HALF" | null };

  it("is PRESENT when there's a check-in, even with no leave", () => {
    expect(deriveDayStatus({ ...base, hasLog: true })).toBe("PRESENT");
  });

  it("is HALF_DAY_LEAVE when checked in on a half-day leave", () => {
    expect(deriveDayStatus({ ...base, hasLog: true, leave: "HALF" })).toBe("HALF_DAY_LEAVE");
  });

  it("is LEAVE for a full-day approved leave with no check-in", () => {
    expect(deriveDayStatus({ ...base, leave: "FULL" })).toBe("LEAVE");
  });

  it("is HOLIDAY when no log and no leave", () => {
    expect(deriveDayStatus({ ...base, holiday: true })).toBe("HOLIDAY");
  });

  it("is WEEKEND for a Saturday with nothing else going on", () => {
    expect(deriveDayStatus({ ...base, date: "2026-10-17" })).toBe("WEEKEND");
  });

  it("is UPCOMING for a future weekday", () => {
    expect(deriveDayStatus({ ...base, date: "2026-10-21", today: "2026-10-20" })).toBe("UPCOMING");
  });

  it("is ABSENT for a past weekday with nothing recorded", () => {
    expect(deriveDayStatus({ ...base, date: "2026-10-19", today: "2026-10-20" })).toBe("ABSENT");
  });
});

describe("validateRegularization", () => {
  it("rejects a future date", () => {
    expect(() =>
      validateRegularization("2026-10-21", "2026-10-20", new Date("2026-10-21T03:30:00Z"), new Date("2026-10-21T12:30:00Z")),
    ).toThrow(ApiError);
  });

  it("rejects check-out at or before check-in", () => {
    expect(() =>
      validateRegularization("2026-10-19", "2026-10-20", new Date("2026-10-19T12:30:00Z"), new Date("2026-10-19T03:30:00Z")),
    ).toThrow(ApiError);
  });

  it("rejects a span longer than 24 hours", () => {
    const checkIn = new Date("2026-10-19T03:30:00Z");
    const checkOut = new Date(checkIn.getTime() + 25 * 60 * 60000);
    expect(() => validateRegularization("2026-10-19", "2026-10-20", checkIn, checkOut)).toThrow(ApiError);
  });

  it("accepts a normal same-day span", () => {
    expect(() =>
      validateRegularization("2026-10-19", "2026-10-20", new Date("2026-10-19T03:30:00Z"), new Date("2026-10-19T12:30:00Z")),
    ).not.toThrow();
  });
});

describe("workedMinutes", () => {
  it("computes minutes between two instants", () => {
    expect(workedMinutes(new Date("2026-10-19T03:30:00Z"), new Date("2026-10-19T12:30:00Z"))).toBe(540);
  });

  it("never goes negative", () => {
    expect(workedMinutes(new Date("2026-10-19T12:30:00Z"), new Date("2026-10-19T03:30:00Z"))).toBe(0);
  });
});

describe("resolvePunchTime", () => {
  const now = new Date("2026-12-17T10:00:00Z");

  it("uses server time when the client sends none", () => {
    expect(resolvePunchTime(null, now)).toBe(now);
  });

  it("keeps an earlier device timestamp (an offline punch)", () => {
    const tapped = new Date("2026-12-17T08:15:00Z");
    expect(resolvePunchTime(tapped, now)).toBe(tapped);
  });

  it("clamps a slightly fast device clock to server time", () => {
    expect(resolvePunchTime(new Date("2026-12-17T10:03:00Z"), now)).toBe(now);
  });

  it("rejects a timestamp well in the future", () => {
    expect(() => resolvePunchTime(new Date("2026-12-17T10:10:00Z"), now)).toThrow(/future/);
  });

  it("rejects a punch older than the outbox window", () => {
    expect(() => resolvePunchTime(new Date(now.getTime() - MAX_PUNCH_AGE_MS - 1000), now)).toThrow(/too old/);
  });
});
