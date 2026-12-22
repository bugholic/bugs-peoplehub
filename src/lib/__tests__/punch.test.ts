import { describe, expect, it } from "vitest";
import { punchMessage, type PunchLog, type PunchResult } from "@/lib/punch";

function result(overrides: Partial<PunchResult> & { session?: PunchLog["sessions"][number] } = {}): PunchResult {
  const { session, ...rest } = overrides;
  const s = session ?? { id: "s1", checkIn: "2026-12-20T03:30:00.000Z", checkOut: "2026-12-20T12:30:00.000Z", workMode: "OFFICE", office: { id: "o1", name: "HQ" } };
  const log: PunchLog = {
    date: "2026-12-20",
    checkIn: s.checkIn,
    checkOut: s.checkOut,
    workedMinutes: 540,
    workMode: s.workMode,
    autoClosed: false,
    autoLogout: false,
    edited: false,
    lateMinutes: 0,
    earlyExitMinutes: 0,
    overtimeMinutes: 0,
    openSince: null,
    sessions: [s],
    remoteRequest: s.workMode === "REMOTE" ? { id: "r1", status: "PENDING" } : null,
  };
  return { log, located: true, checkOutMode: null, checkOutOffice: null, ...rest };
}

describe("punchMessage", () => {
  it("names the office on check-in", () => {
    expect(punchMessage("check-in", result())).toBe("Checked in at HQ.");
  });

  it("says remote when there was no check-in location", () => {
    const r = result({ located: false, session: { id: "s1", checkIn: "x", checkOut: null, workMode: "REMOTE", office: null } });
    expect(punchMessage("check-in", r)).toBe("Checked in as remote. Location was unavailable, so this counts as remote.");
  });

  it("says the office checked out from", () => {
    expect(punchMessage("check-out", result())).toBe("Checked out from HQ. You can check in again any time today.");
  });

  it("warns when a remote session was checked out inside an office", () => {
    const r = result({
      session: { id: "s1", checkIn: "x", checkOut: "y", workMode: "REMOTE", office: null },
      checkOutMode: "OFFICE",
      checkOutOffice: { id: "o1", name: "HQ" },
    });
    expect(punchMessage("check-out", r)).toContain("recorded as remote, but you checked out at HQ");
  });

  it("says remote on a check-out without a location", () => {
    const r = result({
      located: false,
      session: { id: "s1", checkIn: "x", checkOut: "y", workMode: "REMOTE", office: null },
      checkOutMode: null,
    });
    expect(punchMessage("check-out", r)).toBe(
      "Checked out as remote. Location was unavailable at check-out. Your remote work request has been sent to HR. If your location was wrong, request a correction from My attendance.",
    );
  });

  it("warns when an office session was checked out away from the office", () => {
    const r = result({ checkOutMode: "REMOTE" });
    expect(punchMessage("check-out", r)).toContain("Checked out from HQ. Your location at check-out was outside the office");
  });
});
