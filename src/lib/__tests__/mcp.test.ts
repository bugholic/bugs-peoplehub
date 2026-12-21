import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ORG = "org_test_mcp";
const OTHER_ORG = "org_test_mcp_other";

// Clerk Backend API stand-in: memberships for resolveMcpSession, the org for ensureOrganization,
// a user for provisioning, and memberships for GET /api/roles.
const clerk = {
  users: {
    getOrganizationMembershipList: vi.fn(),
    getUser: vi.fn(),
  },
  organizations: {
    getOrganization: vi.fn(async () => ({ name: "Mcp Test Co" })),
    getOrganizationMembershipList: vi.fn(async () => ({ data: [] })),
  },
};
vi.mock("@clerk/nextjs/server", () => ({
  // Outside runAsSession there is no signed-in request: everything must come from the bound session.
  auth: async () => ({ userId: null, orgId: null }),
  currentUser: async () => null,
  clerkClient: async () => clerk,
}));

import type { McpServer } from "@modelcontextprotocol/server";
import { db, dbUnscoped, runAsOrganization } from "../db";
import { defaultPermissions } from "../permissions";
import { parseIsoDate } from "../dates";
import type { Session } from "../session";
import { ALL_MODULES } from "../plans";
import { mcpResourceUrl } from "../mcp/config";
import { McpSessionError, pickOrganization, resolveMcpSession, type OrgChoice } from "../mcp/session";
import { registerPeopleHubTools, type ResolveContext } from "../mcp/server";
import { MCP_TOOLS, type ToolContext } from "../mcp/tools";

const acme: OrgChoice = { id: "org_a", name: "Acme", slug: "acme", role: "org:admin" };
const globex: OrgChoice = { id: "org_b", name: "Globex", slug: null, role: "org:member" };

describe("pickOrganization", () => {
  it("uses the only organization when none is named", () => {
    expect(pickOrganization([acme])).toBe(acme);
  });
  it("matches by id, slug or name, case-insensitively", () => {
    expect(pickOrganization([acme, globex], "org_b")).toBe(globex);
    expect(pickOrganization([acme, globex], "ACME")).toBe(acme);
    expect(pickOrganization([acme, globex], " globex ")).toBe(globex);
  });
  it("asks which one when there are several, and names them", () => {
    expect(() => pickOrganization([acme, globex])).toThrow(McpSessionError);
    expect(() => pickOrganization([acme, globex])).toThrow(/Acme \(acme\), Globex/);
  });
  it("refuses an organization the user isn't in, and having none", () => {
    expect(() => pickOrganization([acme], "Initech")).toThrow(/aren't a member/);
    expect(() => pickOrganization([])).toThrow(/isn't in any organization/);
  });
});

describe("mcpResourceUrl", () => {
  it("lists localhost in development and every configured origin", () => {
    expect(mcpResourceUrl({ NODE_ENV: "development" })).toEqual(["http://localhost:3000/api/mcp"]);
    expect(mcpResourceUrl({ NODE_ENV: "production", APP_URL: "https://hr.acme.com/", VERCEL_URL: "peoplehub-git-x.vercel.app" })).toEqual([
      "https://hr.acme.com/api/mcp",
      "https://peoplehub-git-x.vercel.app/api/mcp",
    ]);
  });
  it("is pinned by MCP_RESOURCE_URL", () => {
    expect(mcpResourceUrl({ NODE_ENV: "production", MCP_RESOURCE_URL: "https://proxy.example/api/mcp" })).toBe("https://proxy.example/api/mcp");
  });
});

// Needs a real Postgres (DATABASE_URL); skipped otherwise. Throwaway orgs, cleaned up after.
describe.skipIf(!process.env.DATABASE_URL)("MCP company setup tools (against the DB)", () => {
  type Callback = (args: Record<string, unknown>, ctx: { http?: { authInfo?: unknown } }) => Promise<{ content: { text: string }[]; isError?: boolean }>;
  const callbacks = new Map<string, Callback>();
  const fakeServer = {
    registerTool: (name: string, _config: unknown, cb: Callback) => callbacks.set(name, cb),
    registerPrompt: () => undefined,
  } as unknown as McpServer;

  let caller: Session;
  const resolve: ResolveContext = async () => ({ session: caller, organization: { id: ORG, name: "Mcp Test Co", slug: null, role: "org:admin" }, organizations: [] }) satisfies ToolContext;
  registerPeopleHubTools(fakeServer, resolve, () => "user_mcp");

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await callbacks.get(name)!(args, {});
    const text = res.content[0].text;
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {}
    return { isError: !!res.isError, data: data as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  let adminId: string;
  const session = (role: Session["role"], employeeId = adminId): Session => ({
    userId: "user_mcp",
    organizationId: ORG,
    employeeId,
    role,
    name: "Admin",
    accessRole: null,
    permissions: defaultPermissions(role),
    plan: { planId: "plan_test", planName: "Test", status: "ACTIVE", active: true, modules: ALL_MODULES, maxEmployees: null, expiresAt: null },
  });

  async function cleanup() {
    for (const org of [ORG, OTHER_ORG]) {
      const where = { organizationId: org };
      await dbUnscoped.holiday.deleteMany({ where });
      await dbUnscoped.leaveBalanceAdjustment.deleteMany({ where });
      await dbUnscoped.leaveBalance.deleteMany({ where });
      await dbUnscoped.notification.deleteMany({ where });
      await dbUnscoped.leaveRequest.deleteMany({ where });
      await dbUnscoped.remoteWorkRequest.deleteMany({ where });
      await dbUnscoped.attendanceSession.deleteMany({ where });
      await dbUnscoped.attendanceLog.deleteMany({ where });
      await dbUnscoped.employee.updateMany({ where, data: { reportingManagerId: null } });
      await dbUnscoped.employee.deleteMany({ where });
      await dbUnscoped.department.deleteMany({ where });
      await dbUnscoped.designation.deleteMany({ where });
      await dbUnscoped.shift.deleteMany({ where });
      await dbUnscoped.location.deleteMany({ where });
      await dbUnscoped.accessRole.deleteMany({ where });
      await dbUnscoped.leaveType.deleteMany({ where });
      await dbUnscoped.organization.deleteMany({ where: { id: org } });
    }
  }

  beforeAll(async () => {
    await cleanup();
    adminId = await runAsOrganization(ORG, async () =>
      (
        await db.employee.create({
          data: { empCode: "M001", firstName: "Admin", lastName: "Mcp", email: "admin@mcp.test", joinDate: parseIsoDate("2024-01-01"), clerkUserId: "user_mcp" },
        })
      ).id,
    );
    caller = session("ADMIN");
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  it("registers every tool", () => {
    expect([...callbacks.keys()].sort()).toEqual(MCP_TOOLS.map((t) => t.name).sort());
  });

  it("get_company_setup reports an empty organization's gaps and the caller's rights", async () => {
    const { isError, data } = await call("get_company_setup");
    expect(isError).toBe(false);
    expect(data.organization.settings.name).toBe("Mcp Test Co");
    expect(data.you.canChange.roles).toBe(true);
    expect(data.employeeCount).toBe(1);
    expect(data.stillToDo.join(" ")).toMatch(/locations[^]*shifts[^]*departments[^]*designations[^]*holidays[^]*add_employees/);
  });

  it("creates the basics through the API and skips duplicates on a re-run", async () => {
    expect((await call("update_organization_settings", { timeZone: "Asia/Kolkata", weekOff: "0,6" })).data.weekOff).toBe("0,6");

    const first = await call("add_departments", { names: ["Engineering", "People Ops"] });
    expect(first.data.summary).toBe("2 created, 0 skipped, 0 failed");
    const again = await call("add_departments", { names: ["engineering", "Sales"] });
    expect(again.data.summary).toBe("1 created, 1 skipped, 0 failed");

    await call("add_designations", { names: ["Engineer", "Engineering Manager"] });
    const loc = await call("create_location", { name: "Pune HQ", latitude: 18.52, longitude: 73.85 });
    expect(loc.isError).toBe(false);
    const shift = await call("create_shift", { name: "General", startTime: "09:30", endTime: "18:30", isDefault: true });
    expect(shift.data.isDefault).toBe(true);

    const holidays = await call("add_holidays", {
      holidays: [
        { date: "2026-01-26", name: "Republic Day" },
        { date: "2026-09-14", name: "Ganesh Chaturthi", location: "pune hq" },
      ],
    });
    expect(holidays.data.summary).toBe("2 created, 0 skipped, 0 failed");
    expect((await call("add_holidays", { holidays: [{ date: "2026-01-26", name: "republic day" }] })).data.summary).toBe("0 created, 1 skipped, 0 failed");
  });

  it("validation errors come back as readable failures, not exceptions", async () => {
    const bad = await call("create_shift", { name: "Night", startTime: "25:00", endTime: "06:00" });
    expect(bad.isError).toBe(true);
    expect(bad.data).toMatch(/startTime: Must be a time in HH:mm format/);
  });

  it("add_employees resolves names and managers in order, and reports per-person problems", async () => {
    const res = await call("add_employees", {
      employees: [
        { firstName: "Mira", lastName: "Lead", email: "mira@mcp.test", joinDate: "2025-04-01", department: "engineering", designation: "Engineering Manager", location: "Pune HQ" },
        { firstName: "Ravi", lastName: "Dev", email: "ravi@mcp.test", joinDate: "2025-05-01", department: "Engineering", designation: "Engineer", reportingManager: "MIRA@mcp.test", shift: "General" },
        { firstName: "Typo", lastName: "Dept", email: "typo@mcp.test", joinDate: "2025-05-01", department: "Engneering" },
        { firstName: "Admin", lastName: "Again", email: "admin@mcp.test", joinDate: "2025-05-01" },
      ],
    });
    expect(res.data.summary).toBe("2 created, 1 skipped, 1 failed");
    expect(res.data.failed[0]).toMatchObject({ item: "typo@mcp.test" });
    expect(res.data.failed[0].error).toMatch(/No department named "Engneering".*Engineering/);

    const ravi = await runAsOrganization(ORG, () =>
      db.employee.findFirstOrThrow({ where: { email: "ravi@mcp.test" }, include: { reportingManager: true, department: true, shift: true } }),
    );
    expect(ravi.reportingManager?.email).toBe("mira@mcp.test");
    expect(ravi.department?.name).toBe("Engineering");
    expect(ravi.shift?.name).toBe("General");
  });

  it("update_employee finds people by email and changes references by name", async () => {
    const res = await call("update_employee", { employee: "ravi@mcp.test", designation: "Engineering Manager", reportingManager: null });
    expect(res.isError).toBe(false);
    const ravi = await runAsOrganization(ORG, () => db.employee.findFirstOrThrow({ where: { email: "ravi@mcp.test" }, include: { designation: true } }));
    expect(ravi.designation?.name).toBe("Engineering Manager");
    expect(ravi.reportingManagerId).toBeNull();
  });

  it("adjust_leave_balance credits and debits by leave type code, and refuses your own balance", async () => {
    const lt = await call("create_leave_type", { name: "Casual Leave MCP", code: "CLM", annualQuota: 12 });
    expect(lt.isError).toBe(false);

    const before = await call("get_leave_balances", { employee: "ravi@mcp.test" });
    const grantedBefore = before.data.balances.find((b: { code: string }) => b.code === "CLM").granted;

    const credit = await call("adjust_leave_balance", { employee: "ravi@mcp.test", leaveType: "clm", days: 2, reason: "Worked on a holiday" });
    expect(credit.isError).toBe(false);
    expect(credit.data.adjustment).toMatchObject({ days: 2, kind: "MANUAL" });
    expect(credit.data.balance.granted).toBe(grantedBefore + 2);

    const debit = await call("adjust_leave_balance", { employee: "RAVI@mcp.test", leaveType: "Casual Leave MCP", days: -0.5, reason: "Correction" });
    expect(debit.data.balance.granted).toBe(grantedBefore + 1.5);

    const tooMuch = await call("adjust_leave_balance", { employee: "ravi@mcp.test", leaveType: "CLM", days: -365, reason: "Wipe it" });
    expect(tooMuch.isError).toBe(true);
    expect(tooMuch.data).toMatch(/below zero/);

    expect((await call("adjust_leave_balance", { employee: "admin@mcp.test", leaveType: "CLM", days: 1, reason: "For me" })).data).toMatch(/your own/);
    expect((await call("adjust_leave_balance", { employee: "ravi@mcp.test", leaveType: "XYZ", days: 1, reason: "Typo" })).data).toMatch(/No leave type named "XYZ".*CLM/);
  });

  it("update_employee: changing status needs employees.deactivate, not just employees.edit", async () => {
    caller = { ...session("EMPLOYEE"), permissions: ["employees.edit", "org.mcp"] };
    try {
      const refused = await call("update_employee", { employee: "ravi@mcp.test", status: "INACTIVE" });
      expect(refused.isError).toBe(true);
      // Profile edits still work with employees.edit alone, and sending the current status isn't a change.
      expect((await call("update_employee", { employee: "ravi@mcp.test", phone: "9876543210", status: "ACTIVE" })).isError).toBe(false);
    } finally {
      caller = session("ADMIN");
    }
    expect((await runAsOrganization(ORG, () => db.employee.findFirstOrThrow({ where: { email: "ravi@mcp.test" } }))).status).toBe("ACTIVE");

    // An admin (holds employees.deactivate) can deactivate and reactivate.
    expect((await call("update_employee", { employee: "ravi@mcp.test", status: "INACTIVE" })).data.status).toBe("INACTIVE");
    expect((await call("update_employee", { employee: "ravi@mcp.test", status: "ACTIVE" })).data.status).toBe("ACTIVE");
  });

  it("access roles: create from permission keys and assign by name", async () => {
    const role = await call("create_access_role", { name: "HR", permissions: ["employees.view_all", "employees.create", "holidays.manage"] });
    expect(role.isError).toBe(false);
    expect((await call("create_access_role", { name: "Bad", permissions: ["employees.fly"] })).data).toMatch(/Unknown permission/);
    expect((await call("assign_access_role", { employee: "mira@mcp.test", role: "hr" })).isError).toBe(false);
    const mira = await runAsOrganization(ORG, () => db.employee.findFirstOrThrow({ where: { email: "mira@mcp.test" } }));
    expect(mira.accessRoleId).toBe(role.data.id);
  });

  it("self-service: a plain employee checks in and out (as remote work) and applies for and withdraws their own leave", async () => {
    const ravi = await runAsOrganization(ORG, () => db.employee.findFirstOrThrow({ where: { email: "ravi@mcp.test" } }));
    caller = session("EMPLOYEE", ravi.id);
    try {
      const before = await call("get_my_attendance");
      expect(before.isError).toBe(false);
      expect(before.data.today).toMatchObject({ date: expect.any(String) });

      const inRes = await call("check_in");
      expect(inRes.isError).toBe(false);
      expect(inRes.data.openSince).not.toBeNull();
      expect(inRes.data.sessions.at(-1).workMode).toBe("REMOTE");
      expect((await call("check_in")).data).toMatch(/already checked in/);
      expect((await call("get_my_attendance")).data.today.openSince).not.toBeNull();

      const outRes = await call("check_out");
      expect(outRes.isError).toBe(false);
      expect(outRes.data.openSince).toBeNull();
      expect(outRes.data.remoteRequest.status).toBe("PENDING");
      expect((await call("check_out")).data).toMatch(/not checked in/);

      // A weekday at least two weeks out, so it is in the future and a working day (week off is Sat/Sun).
      const day = new Date();
      day.setUTCDate(day.getUTCDate() + 14);
      while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
      const date = day.toISOString().slice(0, 10);

      const own = await call("get_leave_balances");
      expect(own.data.employeeId).toBe(ravi.id);
      expect(own.data.balances.some((b: { code: string }) => b.code === "CLM")).toBe(true);
      const preview = await call("preview_leave", { leaveType: "CLM", fromDate: date, toDate: date });
      expect(preview.data).toMatchObject({ days: 1, covered: true });

      expect((await call("apply_leave", { fromDate: date, toDate: date, reason: "Family function" })).data).toMatch(/Give leaveType/);
      const applied = await call("apply_leave", { leaveType: "clm", fromDate: date, toDate: date, reason: "Family function" });
      expect(applied.isError).toBe(false);
      expect(applied.data).toMatchObject({ status: "PENDING", days: 1, employee: { id: ravi.id } });
      expect((await call("apply_leave", { leaveType: "CLM", fromDate: date, toDate: date, reason: "Again" })).data).toMatch(/already have leave booked/);

      const mine = await call("list_my_leave_requests", { status: "PENDING" });
      expect(mine.data.items.map((r: { id: string }) => r.id)).toEqual([applied.data.id]);

      const withdrawn = await call("withdraw_leave", { id: applied.data.id });
      expect(withdrawn.data.status).toBe("CANCELLED");
      expect((await call("withdraw_leave", { id: applied.data.id })).data).toMatch(/already cancelled/);
    } finally {
      caller = session("ADMIN");
    }
    // The admin can't withdraw someone else's leave through their own self-service tool.
    const other = await runAsOrganization(ORG, async () => {
      const lt = await db.leaveType.findFirstOrThrow({ where: { code: "CLM" } });
      return db.leaveRequest.create({
        data: { employeeId: ravi.id, leaveTypeId: lt.id, fromDate: parseIsoDate("2030-01-07"), toDate: parseIsoDate("2030-01-07"), days: 1, reason: "Test", dayPart: "FULL" },
      });
    });
    expect((await call("withdraw_leave", { id: other.id })).data).toMatch(/your own leave/);
  });

  it("acts with the caller's own permissions: a plain employee is refused", async () => {
    caller = session("EMPLOYEE");
    try {
      const depts = await call("add_departments", { names: ["Shadow IT"] });
      expect(depts.data.summary).toBe("0 created, 0 skipped, 1 failed");
      expect((await call("add_employees", { employees: [{ firstName: "X", lastName: "Y", email: "x@mcp.test", joinDate: "2025-01-01" }] })).isError).toBe(true);
      expect((await call("create_access_role", { name: "Mine", permissions: [] })).isError).toBe(true);
      const setup = await call("get_company_setup");
      expect(setup.data.you.canChange.addEmployees).toBe(false);
      expect(setup.data.roles).toBeUndefined();
    } finally {
      caller = session("ADMIN");
    }
    expect(await runAsOrganization(ORG, () => db.department.count({ where: { name: "Shadow IT" } }))).toBe(0);
  });

  it("stays inside the caller's organization", async () => {
    const otherDept = await runAsOrganization(OTHER_ORG, () => db.department.create({ data: { name: "Elsewhere" } }));
    const res = await call("delete_department", { id: otherDept.id });
    expect(res.isError).toBe(true);
    expect(res.data).toMatch(/not found/i);
    expect(await runAsOrganization(OTHER_ORG, () => db.department.count())).toBe(1);
  });

  describe("resolveMcpSession", () => {
    it("builds the session from the Clerk membership and the linked employee", async () => {
      clerk.users.getOrganizationMembershipList.mockResolvedValueOnce({
        data: [{ organization: { id: ORG, name: "Mcp Test Co", slug: "mcp" }, role: "org:admin" }],
      });
      const { session: s, organization } = await resolveMcpSession("user_mcp");
      expect(organization.id).toBe(ORG);
      expect(s).toMatchObject({ organizationId: ORG, employeeId: adminId, role: "ADMIN" });
    });

    it("links a directory record by verified email on first use", async () => {
      clerk.users.getOrganizationMembershipList.mockResolvedValueOnce({
        data: [{ organization: { id: ORG, name: "Mcp Test Co", slug: "mcp" }, role: "org:member" }],
      });
      clerk.users.getUser.mockResolvedValueOnce({
        id: "user_ravi",
        firstName: "Ravi",
        lastName: "Dev",
        primaryEmailAddressId: "e1",
        emailAddresses: [{ id: "e1", emailAddress: "Ravi@mcp.test", verification: { status: "verified" } }],
      });
      // A plain employee has no org.mcp: refused, but the record is still linked.
      await expect(resolveMcpSession("user_ravi")).rejects.toThrow(/Connect AI assistants \(MCP\)/);
      const ravi = await runAsOrganization(ORG, () => db.employee.findFirstOrThrow({ where: { email: "ravi@mcp.test" } }));
      expect(ravi.clerkUserId).toBe("user_ravi");

      // Granting org.mcp through a custom access role lets them connect.
      await runAsOrganization(ORG, async () => {
        const role = await db.accessRole.create({ data: { name: "AI setup", permissions: ["org.mcp"] } });
        await db.employee.update({ where: { id: ravi.id }, data: { accessRoleId: role.id } });
      });
      clerk.users.getOrganizationMembershipList.mockResolvedValueOnce({
        data: [{ organization: { id: ORG, name: "Mcp Test Co", slug: "mcp" }, role: "org:member" }],
      });
      const { session: s } = await resolveMcpSession("user_ravi");
      expect(s.role).toBe("EMPLOYEE");
      expect(s.employeeId).toBe(ravi.id);
      expect(s.permissions).toContain("org.mcp");
    });

    it("needs the organization named when the user has several", async () => {
      clerk.users.getOrganizationMembershipList.mockResolvedValue({
        data: [
          { organization: { id: ORG, name: "Mcp Test Co", slug: "mcp" }, role: "org:admin" },
          { organization: { id: OTHER_ORG, name: "Other Co", slug: null }, role: "org:member" },
        ],
      });
      await expect(resolveMcpSession("user_mcp")).rejects.toThrow(/2 organizations/);
      expect((await resolveMcpSession("user_mcp", "mcp")).session.employeeId).toBe(adminId);
      // No employee in the other org and Clerk has no verified email for them: a clear error, not a crash.
      clerk.users.getUser.mockResolvedValueOnce({ id: "user_mcp", primaryEmailAddressId: null, emailAddresses: [] });
      await expect(resolveMcpSession("user_mcp", "Other Co")).rejects.toThrow(/active employee profile in Other Co/);
      clerk.users.getOrganizationMembershipList.mockReset();
    });
  });
});
