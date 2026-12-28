import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ORG = "org_test_approvals";
vi.mock("../request-auth", () => ({ getRequestIdentity: async () => ({ organizationId: ORG }) }));

import { deleteUsers, seedMembers } from "./seed-org";
import { db, dbUnscoped } from "../db";
import { applyLeave } from "../leave";
import { canDecide, escalateStaleApprovals, onEmployeeChanged, resolveApprover } from "../approvals";
import { assertCanApprove, sessionForMember } from "../authz";
import { defaultPermissions } from "../permissions";
import type { Session } from "../session";
import { ALL_MODULES } from "../plans";
import { parseIsoDate, todayIso } from "../dates";

describe("canDecide", () => {
  it("needs an active, signed-up person, whatever their role", () => {
    expect(canDecide({ status: "ACTIVE", clerkUserId: "u" })).toBe(true);
    expect(canDecide({ status: "INACTIVE", clerkUserId: "u" })).toBe(false);
    expect(canDecide({ status: "ACTIVE", clerkUserId: null })).toBe(false);
  });
});

const ROLES = { a_ceo: "admin", a_vp: "manager", a_mgr: "manager", a_lead: "member", a_emp: "member", a_x: "member" };

async function cleanup() {
  await deleteUsers(Object.keys(ROLES));
  const where = { organizationId: ORG };
  await dbUnscoped.notification.deleteMany({ where });
  await dbUnscoped.leaveRequest.deleteMany({ where });
  await dbUnscoped.leaveBalance.deleteMany({ where });
  // Managers are referenced by reportees: clear the links first.
  await dbUnscoped.employee.updateMany({ where, data: { reportingManagerId: null } });
  await dbUnscoped.employee.deleteMany({ where });
  await dbUnscoped.leaveType.deleteMany({ where });
}

function nextMonday(): string {
  const d = parseIsoDate(todayIso());
  return new Date(d.getTime() + (7 + ((8 - d.getUTCDay()) % 7)) * 86_400_000).toISOString().slice(0, 10);
}

const sessionFor = (employeeId: string, role: "MANAGER" | "EMPLOYEE"): Session => ({
  userId: `a_${employeeId}`,
  organizationId: ORG,
  employeeId,
  role,
  name: employeeId,
  accessRole: null,
  permissions: defaultPermissions(role),
  plan: { planId: "plan_test", planName: "Test", status: "ACTIVE", active: true, modules: ALL_MODULES, maxEmployees: null, expiresAt: null },
});

// Needs a real Postgres (DATABASE_URL); skipped otherwise. Uses a throwaway org and cleans up after itself.
describe.skipIf(!process.env.DATABASE_URL)("approver routing (T12, against the DB)", () => {
  let cl: string;
  let ceo: string;
  let vp: string;
  let mgr: string;
  let lead: string;
  let emp: string;
  let x: string;
  let requestId: string;

  beforeAll(async () => {
    await cleanup();
    await seedMembers(ORG, ROLES);
    cl = (await db.leaveType.create({ data: { name: "Casual", code: "CL", annualQuota: 12 } })).id;
    const mk = async (n: string, managerId: string | null) =>
      (
        await db.employee.create({
          data: {
            empCode: n,
            firstName: n,
            lastName: "T",
            email: `${n}@t.test`,
            joinDate: parseIsoDate("2025-01-01"),
            clerkUserId: `a_${n}`,
            reportingManagerId: managerId,
          },
        })
      ).id;
    ceo = await mk("ceo", null);
    vp = await mk("vp", ceo);
    mgr = await mk("mgr", vp);
    lead = await mk("lead", vp);
    emp = await mk("emp", mgr);
    x = await mk("x", lead);
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  const approverOf = async (id: string) => (await db.leaveRequest.findUniqueOrThrow({ where: { id } })).approverId;
  const titlesFor = async (id: string) =>
    (await db.notification.findMany({ where: { recipientId: id, type: "APPROVAL_ASSIGNED" } })).map((n) => n.title);

  it("routes to the direct manager when they can approve", async () => {
    expect(await resolveApprover(emp)).toBe(mgr);
  });

  it("routes to a reporting manager who only has the Member role", async () => {
    expect(await resolveApprover(x)).toBe(lead);
  });

  it("sends to HR (null), not a skip-level manager, when the direct manager hasn't signed up", async () => {
    await db.employee.update({ where: { id: lead }, data: { clerkUserId: null } });
    expect(await resolveApprover(x)).toBeNull();
    await db.employee.update({ where: { id: lead }, data: { clerkUserId: "a_lead" } });
  });

  it("gives a Member team permissions only while they have an active report", async () => {
    const permissionsOf = async (userId: string) => (await sessionForMember(userId, ORG, "member"))!.permissions;
    expect(await permissionsOf("a_x")).toEqual([]);
    const s = (await sessionForMember("a_lead", ORG, "member"))!;
    expect(s.permissions).toEqual(["leave.approve_team", "attendance.approve_team", "attendance.report_team"]);
    await expect(assertCanApprove(s, x, "attendance")).resolves.toBeUndefined();
    await expect(assertCanApprove(s, emp, "attendance")).rejects.toMatchObject({ status: 403 }); // not their report
    await db.employee.update({ where: { id: x }, data: { status: "INACTIVE" } });
    expect(await permissionsOf("a_lead")).toEqual([]);
    await db.employee.update({ where: { id: x }, data: { status: "ACTIVE" } });
  });

  it("sends the top of the chain to the HR queue (null)", async () => {
    expect(await resolveApprover(ceo)).toBeNull();
  });

  it("applyLeave stores the resolved approver", async () => {
    const day = nextMonday();
    requestId = (await applyLeave(emp, { leaveTypeId: cl, fromDate: day, toDate: day, dayPart: "FULL", reason: "x" })).id;
    expect(await approverOf(requestId)).toBe(mgr);
  });

  it("lets the assigned approver decide even when they're not the direct manager", async () => {
    // vp isn't emp's direct manager: only allowed once the request is assigned to them.
    await expect(assertCanApprove(sessionFor(vp, "MANAGER"), emp, "leave", mgr)).rejects.toMatchObject({ status: 403 });
    await expect(assertCanApprove(sessionFor(vp, "MANAGER"), emp, "leave", vp)).resolves.toBeUndefined();
    // ...and never without approve rights.
    await expect(assertCanApprove(sessionFor(lead, "EMPLOYEE"), x, "leave", lead)).rejects.toMatchObject({ status: 403 });
  });

  it("moves pending requests off a deactivated approver to HR, never to the skip-level manager", async () => {
    await db.employee.update({ where: { id: mgr }, data: { status: "INACTIVE" } });
    expect(await onEmployeeChanged(mgr, { managerChanged: false, deactivated: true })).toBe(1);
    expect(await approverOf(requestId)).toBeNull();
    expect(await titlesFor(vp)).toEqual([]);
    await db.employee.update({ where: { id: mgr }, data: { status: "ACTIVE" } });
  });

  it("re-resolves when the applicant's manager changes", async () => {
    await db.employee.update({ where: { id: emp }, data: { reportingManagerId: mgr } });
    expect(await onEmployeeChanged(emp, { managerChanged: true, deactivated: false })).toBe(1);
    expect(await approverOf(requestId)).toBe(mgr);
  });

  it("escalates a stale request straight to HR, skipping the skip-level manager", async () => {
    const now = new Date();
    const stale = new Date(now.getTime() - 4 * 86_400_000);
    await db.leaveRequest.update({ where: { id: requestId }, data: { approverAssignedAt: stale } });
    expect(await escalateStaleApprovals(now, 3)).toEqual({ repaired: 0, escalated: 1 });
    expect(await approverOf(requestId)).toBeNull(); // HR queue
    expect(await titlesFor(vp)).toEqual([]);

    // Already with HR: nothing more to escalate.
    await db.leaveRequest.update({ where: { id: requestId }, data: { approverAssignedAt: stale } });
    expect(await escalateStaleApprovals(now, 3)).toEqual({ repaired: 0, escalated: 0 });
  });

  it("repairs requests stuck on someone deactivated outside the app flow", async () => {
    await db.leaveRequest.update({ where: { id: requestId }, data: { approverId: lead, approverAssignedAt: new Date() } });
    await db.employee.update({ where: { id: lead }, data: { status: "INACTIVE" } });
    const res = await escalateStaleApprovals(new Date(), 3);
    expect(res.repaired).toBe(1);
    expect(await approverOf(requestId)).toBe(mgr);
  });
});
