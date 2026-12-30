"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { matchOffice, type GeoPoint, type Geofence } from "@/lib/geo";

type OfficeLocation = { id: string; name: string; latitude: number | null; longitude: number | null; radiusMeters: number };
type Fix = { point: GeoPoint | null; ready: boolean };

/**
 * Advisory office/remote result from the browser's location, mirroring the mobile AppLocationProvider.
 * The server still decides mode from the coordinates sent with each punch. Returns null until both a
 * position and the office geofences are known, so callers fall back to the persisted day mode.
 */
export function useLiveWorkMode(enabled: boolean): "OFFICE" | "REMOTE" | null {
  const [fix, setFix] = useState<Fix>({ point: null, ready: false });
  const [offices, setOffices] = useState<Geofence[] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    apiFetch<{ items: OfficeLocation[] }>("/api/locations")
      .then((r) => {
        if (!live) return;
        setOffices(
          r.items.flatMap((item) =>
            item.latitude != null && item.longitude != null
              ? [{ id: item.id, name: item.name, latitude: item.latitude, longitude: item.longitude, radiusMeters: item.radiusMeters }]
              : [],
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || typeof navigator === "undefined" || !navigator.geolocation) return;
    let live = true;

    const detect = () => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (!live) return;
          setFix({ point: { latitude: position.coords.latitude, longitude: position.coords.longitude }, ready: true });
        },
        () => {
          if (!live) return;
          setFix({ point: null, ready: true });
        },
        { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
      );
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") detect();
    };

    detect();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled]);

  if (!fix.ready || !fix.point || !offices) return null;
  return matchOffice(fix.point, offices) ? "OFFICE" : "REMOTE";
}
