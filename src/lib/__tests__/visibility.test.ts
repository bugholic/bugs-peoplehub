import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ORG = "org_test_visibility";
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ orgId: ORG }), clerkClient: async () => ({}) }));

// The routes under test call requireSession(); hand them whoever `viewer` is.
let viewer: Session;
vi.mock("@/lib/authz", async (orig) => ({ ...(await orig<typeof import("@/lib/authz")>()), requireSession: async () => viewer }));

import { db, dbUnscoped } from "../db";
import { defaultPermissions, ROLE_PRESETS, type Permission } from "../permissions";
import { seesWholeOrganization, visibilityFor } from "../visibility";
import type { Session } from "../session";
import { ALL_MODULES } from "../plans";
import { parseIsoDate } from "../dates";
import { GET as orgChart } from "@/app/api/org-chart/route";
import { GET as employeeList } from "@/app/api/employees/route";
import { GET as employeeDetail } from "@/app/api/employees/[id]/route";
import { GET as lookups } from "@/app/api/lookups/route";

const where = { organizationId: ORG };
async function cleanup() {
  await dbUnscoped.employee.updateMany({ where, data: { reportingManagerId: null } });
  await dbUnscoped.employee.deleteMany({ where });
}

const as = (employeeId: string, permissions: Permission[] = defaultPermissions("EMPLOYEE")): Session => ({
  userId: `v_${employeeId}`,
  organizationId: ORG,
  employeeId,
  role: "EMPLOYEE",
  name: employeeId,
  accessRole: null,
  permissions,
  plan: { planId: "plan_test", planName: "Test", status: "ACTIVE", active: true, modules: ALL_MODULES, maxEmployees: null, expiresAt: null },
});

describe("seesWholeOrganization", () => {
  it("is false for employees and managers, true for HR and anyone with view_all", () => {
    expect(seesWholeOrganization({ permissions: defaultPermissions("EMPLOYEE") })).toBe(false);
    expect(seesWholeOrganization({ permissions: defaultPermissions("MANAGER") })).toBe(false);
    expect(seesWholeOrganization({ permissions: ROLE_PRESETS.find((p) => p.id === "hr")!.permissions })).toBe(true);
    expect(seesWholeOrganization({ permissions: ["employees.view_all"] })).toBe(true);
    expect(seesWholeOrganization({ permissions: defaultPermissions("ADMIN") })).toBe(true);
  });
});

// Needs a real Postgres (DATABASE_URL); skipped otherwise. Throwaway org, cleans up after itself.
describe.skipIf(!process.env.DATABASE_URL)("L1 visibility (against the DB)", () => {
  // e1 -> e2 -> e3 (e1 manages e2, e2 manages e3); e2b is e2's peer under e1; e0 manages e1.
  let e0: string, e1: string, e2: string, e2b: string, e3: string;

  beforeAll(async () => {
    await cleanup();
    const mk = async (n: string, managerId: string | null) =>
      (
        await db.employee.create({
          data: { empCode: n, firstName: n, lastName: "V", email: `${n}@v.test`, joinDate: parseIsoDate("2025-01-01"), reportingManagerId: managerId },
        })
      ).id;
    e0 = await mk("e0", null);
    e1 = await mk("e1", e0);
    e2 = await mk("e2", e1);
    e2b = await mk("e2b", e1);
    e3 = await mk("e3", e2);
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  const ids = async (s: Session) => {
    const v = await visibilityFor(s);
    return v.all ? "all" : [...v.ids].sort();
  };
  const json = async (res: Response) => ({ status: res.status, body: await res.json() });
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

  it("a person sees themselves, their manager and their direct reports only", async () => {
    expect(await ids(as(e1))).toEqual([e0, e1, e2, e2b].sort());
    expect(await ids(as(e2))).toEqual([e1, e2, e3].sort());
    expect(await ids(as(e3))).toEqual([e2, e3].sort());
    expect(await ids(as(e3, ["employees.view_all"]))).toBe("all");
  });

  it("Organization Chart: E1 sees E2 but not E3, and E2's link to E1's manager is cut", async () => {
    viewer = as(e1, defaultPermissions("MANAGER"));
    const { body } = await json(await orgChart(new Request("http://t/api/org-chart"), undefined));
    expect(body.scope).toBe("team");
    const byId = new Map(body.nodes.map((n: { id: string; managerId: string | null }) => [n.id, n.managerId]));
    expect([...byId.keys()].sort()).toEqual([e0, e1, e2, e2b].sort());
    expect(byId.has(e3)).toBe(false);
    expect(byId.get(e0)).toBeNull();
    expect(byId.get(e2)).toBe(e1);
  });

  it("Organization Chart: HR sees the whole organization", async () => {
    viewer = as(e3, ["employees.view_all"]);
    const { body } = await json(await orgChart(new Request("http://t/api/org-chart"), undefined));
    expect(body.scope).toBe("organization");
    expect(body.nodes.map((n: { id: string }) => n.id).sort()).toEqual([e0, e1, e2, e2b, e3].sort());
  });

  it("directory search can't reach past one level", async () => {
    viewer = as(e1, defaultPermissions("MANAGER"));
    const { body } = await json(await employeeList(new Request("http://t/api/employees?q=e3"), undefined));
    expect(body.items).toEqual([]);
    const all = await json(await employeeList(new Request("http://t/api/employees?pageSize=50"), undefined));
    expect(all.body.items.map((e: { id: string }) => e.id).sort()).toEqual([e0, e1, e2, e2b].sort());
    // e1's own manager (e0) is visible, but e0's manager field (none here) and e2's link stay consistent.
    expect(all.body.items.find((e: { id: string }) => e.id === e2).reportingManagerId).toBe(e1);
  });

  it("profile: 404 for someone two levels away; your manager's manager is hidden", async () => {
    viewer = as(e1);
    expect((await employeeDetail(new Request("http://t"), ctx(e3))).status).toBe(404);

    viewer = as(e3);
    const { status, body } = await json(await employeeDetail(new Request("http://t"), ctx(e2)));
    expect(status).toBe(200);
    expect(body.reportingManager).toBeNull(); // e2 reports to e1, who is two levels above e3
    expect((await employeeDetail(new Request("http://t"), ctx(e1))).status).toBe(404);
  });

  it("people pickers follow the same rule", async () => {
    viewer = as(e2);
    const { body } = await json(await lookups(new Request("http://t/api/lookups"), undefined));
    expect(body.managers.map((m: { id: string }) => m.id).sort()).toEqual([e1, e2, e3].sort());
  });
});
