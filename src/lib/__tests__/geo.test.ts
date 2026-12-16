import { describe, expect, it } from "vitest";
import { distanceMeters, locationFlags, matchOffice } from "@/lib/geo";

const hq = { id: "hq", name: "HQ", latitude: 12.9716, longitude: 77.5946, radiusMeters: 200 };

describe("distanceMeters", () => {
  it("is zero for the same point", () => {
    expect(distanceMeters(hq, hq)).toBe(0);
  });

  it("matches a known distance (Bengaluru to Mumbai is ~840 km)", () => {
    const mumbai = { latitude: 19.076, longitude: 72.8777 };
    expect(distanceMeters(hq, mumbai) / 1000).toBeCloseTo(845, -1);
  });
});

describe("matchOffice", () => {
  // ~0.001° of latitude is ~111 m
  const near = { latitude: 12.9726, longitude: 77.5946 };
  const far = { latitude: 12.9816, longitude: 77.5946 };

  it("matches a point inside the radius", () => {
    expect(matchOffice(near, [hq])?.id).toBe("hq");
  });

  it("is null (remote) outside every radius", () => {
    expect(matchOffice(far, [hq])).toBeNull();
  });

  it("is null (remote) when there's no location", () => {
    expect(matchOffice(null, [hq])).toBeNull();
  });

  it("picks the nearest office when geofences overlap", () => {
    const annex = { id: "annex", name: "Annex", latitude: 12.9727, longitude: 77.5946, radiusMeters: 500 };
    expect(matchOffice(near, [hq, annex])?.id).toBe("annex");
  });
});

describe("locationFlags", () => {
  const at = (d: number) => new Date(Date.UTC(2026, 11, d, 9));
  const fix = (latitude: number, longitude: number, accuracy: number, day: number) => ({ latitude, longitude, accuracy, at: at(day) });

  it("flags identical coordinates and accuracy across recent punches", () => {
    const history = [10, 9, 8].map((d) => fix(12.971612, 77.594634, 8, d));
    const flags = locationFlags(fix(12.971612, 77.594634, 8, 11), history);
    expect(flags).toEqual(expect.arrayContaining(["STATIC_COORDINATES", "CONSTANT_ACCURACY"]));
  });

  it("does not flag natural jitter", () => {
    const history = [fix(12.971641, 77.594612, 12, 10), fix(12.971598, 77.594655, 9, 9), fix(12.971633, 77.594601, 17, 8)];
    expect(locationFlags(fix(12.971619, 77.594644, 11, 11), history)).toEqual([]);
  });

  it("needs enough history before calling coordinates static", () => {
    expect(locationFlags(fix(12.971612, 77.594634, 8, 11), [fix(12.971612, 77.594634, 8, 10)])).toEqual([]);
  });

  it("flags hand-typed low-precision coordinates", () => {
    expect(locationFlags(fix(12.9716, 77.5946, 5, 11), [])).toContain("LOW_PRECISION");
  });

  it("flags a jump no one could travel", () => {
    const flags = locationFlags({ ...fix(19.076, 72.8777, 10, 11), at: new Date(Date.UTC(2026, 11, 11, 9, 5)) }, [
      { ...fix(12.971612, 77.594634, 10, 11), at: new Date(Date.UTC(2026, 11, 11, 9, 0)) },
    ]);
    expect(flags).toContain("IMPOSSIBLE_TRAVEL");
  });
});
