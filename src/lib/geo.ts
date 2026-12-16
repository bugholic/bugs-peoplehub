export type GeoPoint = { latitude: number; longitude: number };

export type Geofence = GeoPoint & { id: string; name: string; radiusMeters: number };

const EARTH_RADIUS_METERS = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle (haversine) distance in metres. */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The nearest office whose geofence contains `point`, or null when it's outside all of them (remote). */
export function matchOffice<T extends Geofence>(point: GeoPoint | null | undefined, offices: T[]): T | null {
  if (!point) return null;
  let best: { office: T; distance: number } | null = null;
  for (const office of offices) {
    const distance = distanceMeters(point, office);
    if (distance <= office.radiusMeters && (!best || distance < best.distance)) best = { office, distance };
  }
  return best?.office ?? null;
}

export type LocationFlag = "STATIC_COORDINATES" | "LOW_PRECISION" | "CONSTANT_ACCURACY" | "IMPOSSIBLE_TRAVEL";

export type PunchSample = GeoPoint & { accuracy?: number | null; at: Date };

/** How many earlier punches are compared against the current one. */
export const FLAG_HISTORY = 5;
const MIN_HISTORY_FOR_STATIC = 3;
/** Faster than this between two punches is not a person on the ground (~airliner speed, m/s). */
const MAX_SPEED_MPS = 250;

const decimals = (n: number) => (String(n).split(".")[1] ?? "").length;

/**
 * Heuristics for a mocked GPS fix. Real fixes jitter by metres between punches and report a varying
 * accuracy; mock tools usually repeat one hand-typed point with a fixed accuracy. Advisory only:
 * a laptop on Wi-Fi positioning also repeats coordinates, so callers flag for review, never block.
 * `history` is the employee's earlier punches, newest first.
 */
export function locationFlags(current: PunchSample, history: PunchSample[]): LocationFlag[] {
  const flags: LocationFlag[] = [];

  if (Math.max(decimals(current.latitude), decimals(current.longitude)) <= 4) flags.push("LOW_PRECISION");

  if (history.length >= MIN_HISTORY_FOR_STATIC) {
    const all = [current, ...history];
    if (all.every((p) => p.latitude === current.latitude && p.longitude === current.longitude)) flags.push("STATIC_COORDINATES");
    const accuracies = all.map((p) => p.accuracy);
    if (accuracies.every((a) => a != null && a === accuracies[0])) flags.push("CONSTANT_ACCURACY");
  }

  const last = history[0];
  if (last) {
    const seconds = (current.at.getTime() - last.at.getTime()) / 1000;
    const meters = distanceMeters(current, last);
    // A floor on elapsed time keeps GPS noise between back-to-back punches from reading as speed.
    if (seconds > 0 && meters > 1000 && meters / seconds > MAX_SPEED_MPS) flags.push("IMPOSSIBLE_TRAVEL");
  }
  return flags;
}
