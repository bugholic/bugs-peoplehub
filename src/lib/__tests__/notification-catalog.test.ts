import { describe, expect, it } from "vitest";
import { NOTIFICATION_CATALOG, NOTIFICATION_GROUPS, NOTIFICATION_TYPES } from "../notification-catalog";

describe("NOTIFICATION_CATALOG", () => {
  it("lists every notification type exactly once with wording for Settings -> Email", () => {
    expect(new Set(NOTIFICATION_CATALOG.map((e) => e.type))).toEqual(new Set(NOTIFICATION_TYPES));
    for (const entry of NOTIFICATION_CATALOG) {
      expect(NOTIFICATION_GROUPS).toContain(entry.group);
      expect(entry.label.length).toBeGreaterThan(2);
      expect(entry.description.length).toBeGreaterThan(10);
    }
  });
});
