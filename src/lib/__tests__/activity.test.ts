import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const A = "org_test_activityA";
const B = "org_test_activityB";
const who = { userId: "user_act_admin", organizationId: A, orgRole: "admin" };
vi.mock("../request-auth", () => ({ getRequestIdentity: async () => ({ source: "web", user: null, ...who }) }));

process.env.SECRETS_KEY ??= "0".repeat(64);

import { dbUnscoped } from "../db";
import { runAsSession } from "../authz";
import { recordActivity } from "../activity";
import type { ActivityItem } from "../activity-catalog";
import { resolveMcpSession } from "../mcp/session";
import { GET } from "@/app/api/activity/route";
import { POST as createDepartment } from "@/app/api/departments/route";
import { PATCH as patchEmployee } from "@/app/api/employees/[id]/route";
import { PATCH as patchProfile } from "@/app/api/employees/[id]/profile/route";
import { PUT as putRoleDefaults } from "@/app/api/roles/defaults/route";
import { PATCH as patchOrganization } from "@/app/api/organization/route";
import { PATCH as patchMember } from "@/app/api/organization/members/route";
import { POST as applyForLeave } from "@/app/api/leave/requests/route";
import { POST as approve } from "@/app/api/leave/requests/[id]/approve/route";
import { POST as checkIn } from "@/app/api/attendance/check-in/route";
import { deleteUsers, seedMembers } from "./seed-org";

const USERS = ["user_act_admin", "user_act_emp"];
const send = (method: string, body?: unknown) =>
  new Request("http://x/api/x", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const list = async (query = "") => {
  const res = await GET(new Request(`http://x/api/activity?${query}`), {});
  return { status: res.status, body: (await res.json()) as { items: ActivityItem[]; nextCursor: string | null } };
};
const latest = async () => (await list("limit=1")).body.items[0];

async function cleanup() {
  const where = { organizationId: { in: [A, B] } };
  for (const model of ["activityLog", "notification", "leaveRequest", "leaveBalance", "leaveType", "attendanceLog", "employeeProfile", "employee", "department", "subscription"] as const) {
    await (dbUnscoped[model] as unknown as { deleteMany(a: unknown): Promise<unknown> }).deleteMany({ where });
  }
  await dbUnscoped.organization.deleteMany({ where: { id: { in: [A, B] } } });
  await deleteUsers(USERS);
}

describe.skipIf(!process.env.DATABASE_URL)("activity log", () => {
  let adminId = "";
  let empId = "";
  const asAdmin = () => Object.assign(who, { userId: "user_act_admin", organizationId: A, orgRole: "admin" });
  const asEmployee = () => Object.assign(who, { userId: "user_act_emp", organizationId: A, orgRole: "member" });

  beforeAll(async () => {
    await cleanup();
    await seedMembers(A, { user_act_admin: "admin", user_act_emp: "member" });
    await seedMembers(B, { user_act_admin: "admin" });
    const add = (organizationId: string, empCode: string, firstName: string, clerkUserId: string) =>
      dbUnscoped.employee.create({ data: { organizationId, empCode, firstName, lastName: "Test", email: `${empCode}@act.test`, joinDate: new Date("2026-01-01"), clerkUserId } });
    adminId = (await add(A, "ACT1", "Ada", "user_act_admin")).id;
    empId = (await add(A, "ACT2", "Eve", "user_act_emp")).id;
    await add(B, "ACT1", "Ada", "user_act_admin");
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  it("records who did what, with the fields that changed", async () => {
    expect((await createDepartment(send("POST", { name: "Design" }), {})).status).toBe(201);
    expect(await latest()).toMatchObject({ action: "organization.department_created", source: "APP", actor: { id: adminId, name: "Ada Test" }, summary: "Added the department Design" });

    expect((await patchEmployee(send("PATCH", { lastName: "Stone", reportingManagerId: adminId }), ctx(empId))).status).toBe(200);
    expect(await latest()).toMatchObject({
      action: "employees.updated",
      target: { id: empId, name: "Eve Stone" },
      changes: [
        { field: "Last name", from: "Test", to: "Stone" },
        { field: "Reporting manager", from: null, to: "Ada Test" },
      ],
    });
  });

  it("records nothing for a save that changed nothing, or a refused request", async () => {
    const count = () => dbUnscoped.activityLog.count({ where: { organizationId: A } });
    const before = await count();
    expect((await patchEmployee(send("PATCH", { lastName: "Stone" }), ctx(empId))).status).toBe(200);
    expect((await createDepartment(send("POST", { name: "Design" }), {})).status).toBe(409);
    asEmployee();
    expect((await createDepartment(send("POST", { name: "Nope" }), {})).status).toBe(403);
    asAdmin();
    expect(await count()).toBe(before);
  });

  it("names profile fields but never their values", async () => {
    expect((await patchProfile(send("PATCH", { panNumber: "ABCDE1234F" }), ctx(empId))).status).toBe(200);
    const row = await dbUnscoped.activityLog.findFirstOrThrow({ where: { organizationId: A, action: "employees.profile_updated" } });
    expect(row.summary).toBe("Updated Eve Stone's profile: PAN");
    expect(JSON.stringify(row)).not.toContain("ABCDE1234F");
  });

  it("records role, settings and membership changes", async () => {
    expect((await putRoleDefaults(send("PUT", { role: "EMPLOYEE", permissions: ["holidays.manage"] }), {})).status).toBe(200);
    expect(await latest()).toMatchObject({ action: "roles.defaults_updated", changes: [{ field: "Permissions added", from: null, to: "Manage holiday calendar" }] });

    expect((await patchOrganization(send("PATCH", { weekOff: "0" }), {})).status).toBe(200);
    expect(await latest()).toMatchObject({ action: "organization.settings_updated", changes: [{ field: "Weekly off", from: "Sat, Sun", to: "Sun" }] });

    expect((await patchMember(send("PATCH", { userId: "user_act_emp", role: "MANAGER" }), {})).status).toBe(200);
    expect(await latest()).toMatchObject({ action: "members.role_changed", target: { id: empId }, changes: [{ from: "Member", to: "Manager" }] });
  });

  it("records leave without its reason, and the decision about the applicant", async () => {
    const type = await dbUnscoped.leaveType.create({ data: { organizationId: A, name: "Casual", code: "CL", annualQuota: 12 } });
    asEmployee();
    const day = new Date(Date.now() + 14 * 86_400_000);
    while (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1);
    const date = day.toISOString().slice(0, 10);
    const res = await applyForLeave(send("POST", { leaveTypeId: type.id, fromDate: date, toDate: date, dayPart: "FULL", reason: "private medical thing" }), {});
    expect(res.status).toBe(201);
    const { id } = await res.json();
    asAdmin();
    expect((await approve(send("POST", {}), ctx(id))).status).toBe(200);
    const [approved, requested] = (await list("category=leave")).body.items;
    expect(requested).toMatchObject({ action: "leave.requested", actor: { id: empId } });
    expect(approved).toMatchObject({ action: "leave.approved", actor: { id: adminId }, target: { id: empId } });
    expect(approved.summary).toMatch(/^Approved Eve Stone's Casual, /);
    expect(JSON.stringify([approved, requested])).not.toContain("medical");
  });

  it("records a replayed offline punch once", async () => {
    asEmployee();
    const clientId = "6f1d3f52-0c5b-4a53-9b5e-0f4f0f6f2a11";
    for (let i = 0; i < 2; i++) expect((await checkIn(send("POST", { clientId }), {})).status).toBe(200);
    asAdmin();
    expect((await list("q=checked in")).body.items.map((i) => i.summary)).toEqual(["Checked in remotely"]);
  });

  it("marks what an AI assistant did", async () => {
    const { session } = await resolveMcpSession("user_act_admin", A);
    await runAsSession(session, () => createDepartment(send("POST", { name: "Robotics" }), {}));
    const { items } = (await list("source=AI_ASSISTANT")).body;
    expect(items).toMatchObject([{ summary: "Added the department Robotics", actor: { id: adminId } }]);
  });

  it("is for organization admins only, and only their own organization", async () => {
    asEmployee();
    expect((await list()).status).toBe(403);
    asAdmin();
    who.organizationId = B;
    expect((await list()).body.items).toEqual([]);
    const other = await dbUnscoped.activityLog.findFirstOrThrow({ where: { organizationId: A } });
    expect((await list(`cursor=${other.id}`)).body.items).toEqual([]);
    asAdmin();
  });

  it("filters by person and day, and rejects a reversed range", async () => {
    const about = (await list(`employeeId=${empId}`)).body.items;
    expect(about.length).toBeGreaterThan(3);
    expect(about.every((i) => i.actor.id === empId || i.target?.id === empId)).toBe(true);
    await dbUnscoped.activityLog.createMany({
      // Either side of midnight on 10 March in Asia/Kolkata, the organization's zone.
      data: ["2026-03-09T18:29:59Z", "2026-03-09T18:30:00Z", "2026-03-10T18:29:59Z", "2026-03-10T18:30:00Z"].map((at, i) => ({
        organizationId: A, actorName: "Old", action: "policies.test", summary: `day ${i}`, createdAt: new Date(at),
      })),
    });
    expect((await list("from=2026-03-10&to=2026-03-10")).body.items.map((i) => i.summary)).toEqual(["day 2", "day 1"]);
    expect((await list("from=2026-03-11&to=2026-03-10")).status).toBe(422);
  });

  it("pages through entries with the same timestamp without gaps or repeats", async () => {
    const createdAt = new Date("2026-02-01T00:00:00Z");
    await dbUnscoped.activityLog.createMany({
      data: Array.from({ length: 7 }, (_, i) => ({ organizationId: A, actorName: "Bulk", action: "policies.test", summary: `bulk ${i}`, createdAt })),
    });
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const { body } = await list(`q=bulk&limit=3${cursor ? `&cursor=${cursor}` : ""}`);
      seen.push(...body.items.map((i) => i.id));
      cursor = body.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });

  it("never fails the action it records", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordActivity(A, { name: "x" }, "APP", { action: "policies.test", summary: null as unknown as string })).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
