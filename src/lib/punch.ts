import { apiFetch } from "./api-client";

export type PunchAction = "check-in" | "check-out";

export type WorkSession = {
  id: string;
  checkIn: string;
  checkOut: string | null;
  workMode: "OFFICE" | "REMOTE" | null;
  office: { id: string; name: string } | null;
};

export type PunchLog = {
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  workedMinutes: number;
  workMode: "OFFICE" | "REMOTE" | null;
  /** Closed by the daily job, not the employee (T16). */
  autoClosed: boolean;
  /** Force-logged-out 6h after the shift end, from the check-in location. */
  autoLogout: boolean;
  /** Set directly by an admin edit or import (T17). */
  edited: boolean;
  /** Shift rules (src/lib/shifts.ts); 0 when no shift applies. */
  lateMinutes: number;
  earlyExitMinutes: number;
  overtimeMinutes: number;
  openSince: string | null;
  sessions: WorkSession[];
  remoteRequest: { id: string; status: "PENDING" | "APPROVED" | "REJECTED" } | null;
};

export const WORK_MODE_LABEL = { OFFICE: "Office", REMOTE: "Remote" } as const;

export type PunchResult = {
  log: PunchLog;
  located: boolean;
  /** Check-out responses only: where the check-out fix placed the person (null without a fix). */
  checkOutMode?: "OFFICE" | "REMOTE" | null;
  /** Check-out responses only: the office geofence containing the check-out fix, if any. */
  checkOutOffice?: { id: string; name: string } | null;
};

export type StoredLocation = {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAt: string;
  action: PunchAction;
};

export const LOCATION_STORAGE_KEY = "peoplehub.lastLocation";

/** Resolves null instead of rejecting when location is unsupported, denied or times out. */
export function currentPosition(): Promise<GeolocationPosition | null> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
      enableHighAccuracy: true,
      timeout: 10_000,
      // Always a fresh fix: a cached one could still say "office" after leaving it.
      maximumAge: 0,
    });
  });
}

export function readStoredLocation(): StoredLocation | null {
  try {
    const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredLocation) : null;
  } catch {
    return null;
  }
}

function storeLocation(loc: StoredLocation) {
  try {
    localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(loc));
  } catch {
    // Storage blocked (private mode etc.): the server still gets the location.
  }
}

/**
 * Check in or out with the device's current location. The location is kept in
 * localStorage and sent to the server, which decides office vs remote from it.
 * Without a location the punch still goes through and counts as remote.
 */
export async function punch(action: PunchAction): Promise<PunchResult> {
  const pos = await currentPosition();
  let body: string | undefined;
  if (pos) {
    const { latitude, longitude, accuracy } = pos.coords;
    storeLocation({ latitude, longitude, accuracy, capturedAt: new Date(pos.timestamp).toISOString(), action });
    body = JSON.stringify({ latitude, longitude, accuracy });
  }
  const res = await apiFetch<PunchLog & { checkOutMode?: "OFFICE" | "REMOTE" | null; checkOutOffice?: { id: string; name: string } | null }>(
    `/api/attendance/${action}`,
    { method: "POST", body },
  );
  const { checkOutMode = null, checkOutOffice = null, ...log } = res;
  return { log, located: !!pos, checkOutMode, checkOutOffice };
}

/** A one-line confirmation for the punch that just happened, including where a check-out was recorded. */
export function punchMessage(action: PunchAction, { log, located, checkOutMode, checkOutOffice }: PunchResult): string {
  // The session this punch started or ended is always the latest one.
  const session = log.sessions.at(-1);
  if (action === "check-in") {
    const noLocation = located ? "" : " Location was unavailable, so this counts as remote.";
    return session?.workMode === "OFFICE" ? `Checked in at ${session.office?.name ?? "the office"}.` : `Checked in as remote.${noLocation}`;
  }
  const fixNote = located ? "" : " Location was unavailable at check-out.";
  if (session?.workMode === "REMOTE") {
    if (checkOutOffice) {
      return `Checked out. This session is recorded as remote, but you checked out at ${checkOutOffice.name}. The remote work request went to HR; if you worked from the office, request a correction from My attendance.`;
    }
    return `Checked out as remote.${fixNote} Your remote work request has been sent to HR. If your location was wrong, request a correction from My attendance.`;
  }
  if (session?.workMode === "OFFICE") {
    const at = session.office?.name ?? "the office";
    if (checkOutMode === "REMOTE") {
      return `Checked out from ${at}.${fixNote} Your location at check-out was outside the office; if this is wrong, request a correction from My attendance.`;
    }
    return `Checked out from ${at}.${fixNote} You can check in again any time today.`;
  }
  return "Checked out. You can check in again any time today.";
}
