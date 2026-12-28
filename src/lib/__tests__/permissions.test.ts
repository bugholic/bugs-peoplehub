import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, ROLE_PRESETS, defaultPermissions, effectivePermissions, isPermission, parseRoleDefaults, sanitizePermissions } from "../permissions";

describe("permission catalog", () => {
  it("has unique keys", () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });

  it("presets only reference catalog permissions", () => {
    for (const p of ROLE_PRESETS) for (const k of p.permissions) expect(isPermission(k)).toBe(true);
  });

  it("sanitize drops unknown keys and duplicates", () => {
    expect(sanitizePermissions(["org.structure", "payroll.run", "org.structure"])).toEqual(["org.structure"]);
  });

  it("defaults mirror the behaviour before custom roles", () => {
    expect(defaultPermissions("ADMIN")).toEqual(ALL_PERMISSIONS);
    expect(defaultPermissions("MANAGER")).toEqual(["leave.approve_team", "attendance.approve_team", "attendance.report_team"]);
    expect(defaultPermissions("EMPLOYEE")).toEqual([]);
  });
});

describe("built-in role defaults (Organization.roleDefaults)", () => {
  const overrides = parseRoleDefaults({ MANAGER: ["leave.approve_team", "employees.view_all"], EMPLOYEE: [] });

  it("an organization's own list replaces the factory default; a missing key keeps it", () => {
    expect(defaultPermissions("MANAGER", overrides)).toEqual(["leave.approve_team", "employees.view_all"]);
    expect(defaultPermissions("EMPLOYEE", { MANAGER: [] })).toEqual([]);
    expect(defaultPermissions("MANAGER", { EMPLOYEE: ["org.structure"] })).toEqual(defaultPermissions("MANAGER"));
  });

  it("an empty list is kept as 'nothing', not treated as unset", () => {
    expect(defaultPermissions("MANAGER", parseRoleDefaults({ MANAGER: [] }))).toEqual([]);
  });

  it("ADMIN can't be narrowed, even by a stored ADMIN key", () => {
    expect(parseRoleDefaults({ ADMIN: [] })).toEqual({});
    expect(effectivePermissions("ADMIN", null, { MANAGER: [] })).toEqual(ALL_PERMISSIONS);
    expect(effectivePermissions("ADMIN", null, {}, true)).toEqual(ALL_PERMISSIONS);
  });
  it("adds team permissions to anyone with direct reports, without duplicates", () => {
    const team = ["leave.approve_team", "attendance.approve_team", "attendance.report_team"];
    expect(effectivePermissions("EMPLOYEE", null, {}, true)).toEqual(team);
    expect(effectivePermissions("MANAGER", null, {}, true)).toEqual(team);
    expect(effectivePermissions("EMPLOYEE", ["org.mcp"], {}, true)).toEqual(["org.mcp", ...team]);
    expect(effectivePermissions("EMPLOYEE", ["org.mcp"], {}, false)).toEqual(["org.mcp"]);
  });

  it("a custom access role still wins over the built-in default", () => {
    expect(effectivePermissions("MANAGER", ["org.mcp"], overrides)).toEqual(["org.mcp"]);
    expect(effectivePermissions("MANAGER", null, overrides)).toEqual(["leave.approve_team", "employees.view_all"]);
  });

  it("parsing ignores malformed JSON and unknown keys", () => {
    expect(parseRoleDefaults(null)).toEqual({});
    expect(parseRoleDefaults([])).toEqual({});
    expect(parseRoleDefaults({ MANAGER: "leave.approve_team" })).toEqual({});
    expect(parseRoleDefaults({ EMPLOYEE: ["payroll.run", 3, "org.mcp", "org.mcp"] })).toEqual({ EMPLOYEE: ["org.mcp"] });
  });
});
