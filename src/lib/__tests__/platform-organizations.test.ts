import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const OPERATOR = "platform-operator@seed.test";
const who = { email: OPERATOR, emailVerified: true };
vi.mock("../request-auth", () => ({
  getRequestIdentity: async () => ({
    source: "web",
    userId: "user_plat_op",
    organizationId: null,
    orgRole: null,
    user: { id: "user_plat_op", name: "Op", ...who },
  }),
}));
// Never touch the real bucket or send mail.
const deletedPrefixes: string[] = [];
vi.mock("../storage", async (original) => ({
  ...(await original<typeof import("../storage")>()),
  deleteObjectsWithPrefix: async (prefix: string) => void deletedPrefixes.push(prefix),
}));
const mailed: string[] = [];
const mail = { works: true };
vi.mock("../email/auth", () => ({ sendOrganizationInvitation: async ({ to }: { to: string }) => (mailed.push(to), mail.works) }));

import { dbUnscoped } from "../db";
import { DELETE as DELETE_ORG } from "@/app/api/platform/organizations/[organizationId]/route";
import { DELETE, GET, POST } from "@/app/api/platform/organizations/[organizationId]/admins/route";
import { deleteUsers, seedMembers, seedOrg } from "./seed-org";

const A = "org_test_platA";
const B = "org_test_platB";
const USERS = ["user_plat_op", "user_plat_owner", "user_plat_emp", "user_plat_new", "user_plat_unverified"];

const schema = readFileSync(path.resolve(__dirname, "../../../prisma/schema.prisma"), "utf8");
const tenantModels = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
  .filter(([, , body]) => /^\s+organizationId\s/m.test(body))
  .map(([, name]) => name);

const ctx = (organizationId: string) => ({ params: Promise.resolve({ organizationId }) });
const req = (method: string, body?: unknown, query = "") =>
  new Request(`http://x/api/platform/organizations/x${query}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const code = async (res: Response) => (await res.json()).error.code;

process.env.PLATFORM_ADMIN_EMAILS = OPERATOR;

it("deleteOrganization covers every model with an organizationId", () => {
  const source = readFileSync(path.resolve(__dirname, "../platform-organizations.ts"), "utf8");
  // Member and Invitation go through their ON DELETE CASCADE foreign key.
  const missing = tenantModels
    .filter((m) => m !== "Member" && m !== "Invitation")
    .filter((m) => !source.includes(`dbUnscoped.${m[0].toLowerCase()}${m.slice(1)}.deleteMany({ where })`));
  expect(tenantModels.length).toBeGreaterThan(20);
  expect(missing).toEqual([]);
});

describe.skipIf(!process.env.DATABASE_URL)("platform organization routes", () => {
  const cleanup = async () => {
    const where = { organizationId: { in: [A, B] } };
    await dbUnscoped.leaveRequest.deleteMany({ where });
    await dbUnscoped.leaveType.deleteMany({ where });
    await dbUnscoped.employee.deleteMany({ where });
    await dbUnscoped.subscription.deleteMany({ where });
    await dbUnscoped.organization.deleteMany({ where: { id: { in: [A, B] } } });
    await deleteUsers(USERS);
  };

  beforeEach(async () => {
    await cleanup();
    Object.assign(who, { email: OPERATOR, emailVerified: true });
    deletedPrefixes.length = mailed.length = 0;
    await seedOrg(A, "Plat A");
    await seedMembers(A, { user_plat_owner: "owner", user_plat_emp: "member" });
    await seedMembers(B, { user_plat_emp: "member" });
    for (const [id, emailVerified] of [["user_plat_op", true], ["user_plat_new", true], ["user_plat_unverified", false]] as const) {
      await dbUnscoped.user.create({ data: { id, name: id, email: `${id}@seed.test`, emailVerified } });
    }
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  const roleOf = async (userId: string) =>
    (await dbUnscoped.member.findUnique({ where: { organizationId_userId: { organizationId: A, userId } } }))?.role;
  const assign = (email: string) => POST(req("POST", { email }), ctx(A));

  it("refuses everyone who isn't a platform admin", async () => {
    who.email = "someone@else.test";
    expect((await GET(req("GET"), ctx(A))).status).toBe(403);
    expect((await assign("user_plat_emp@seed.test")).status).toBe(403);
    expect((await DELETE(req("DELETE", undefined, "?userId=user_plat_owner"), ctx(A))).status).toBe(403);
    expect((await DELETE_ORG(req("DELETE", { confirmName: "Plat A" }), ctx(A))).status).toBe(403);
    Object.assign(who, { email: OPERATOR, emailVerified: false });
    expect((await DELETE_ORG(req("DELETE", { confirmName: "Plat A" }), ctx(A))).status).toBe(403);
    expect(await dbUnscoped.organization.count({ where: { id: A } })).toBe(1);
  });

  it("promotes a member in that organization only, and adds a verified account", async () => {
    expect(await (await assign("User_Plat_Emp@seed.test")).json()).toEqual({ outcome: "promoted" });
    expect(await roleOf("user_plat_emp")).toBe("admin");
    expect((await dbUnscoped.member.findFirst({ where: { organizationId: B, userId: "user_plat_emp" } }))?.role).toBe("member");
    expect(await code(await assign("user_plat_emp@seed.test"))).toBe("ALREADY_ADMIN");
    expect(await code(await assign("user_plat_owner@seed.test"))).toBe("ALREADY_ADMIN");

    expect(await (await assign("user_plat_new@seed.test")).json()).toEqual({ outcome: "added" });
    expect(await roleOf("user_plat_new")).toBe("admin");
    expect(mailed).toEqual([]);
  });

  it("invites unknown and unverified people, upgrading a pending lower-role invitation", async () => {
    await dbUnscoped.invitation.create({
      data: { id: "inv_plat", organizationId: A, email: "new@seed.test", role: "member", inviterId: "user_plat_owner", expiresAt: new Date(Date.now() + 60_000) },
    });
    const upgraded = await (await assign("new@seed.test")).json();
    expect(upgraded).toMatchObject({ outcome: "invited", invitation: { id: "inv_plat", role: "admin", emailSent: true } });
    expect(await code(await assign("new@seed.test"))).toBe("ALREADY_INVITED");

    mail.works = false;
    expect(await (await assign("user_plat_unverified@seed.test")).json()).toMatchObject({ outcome: "invited", invitation: { emailSent: false } });
    mail.works = true;
    expect(await roleOf("user_plat_unverified")).toBeUndefined();
    expect(mailed).toEqual(["new@seed.test", "user_plat_unverified@seed.test"]);

    expect((await DELETE(req("DELETE", undefined, "?invitationId=inv_plat"), ctx(B))).status).toBe(404); // another org's
    expect((await DELETE(req("DELETE", undefined, "?invitationId=inv_plat"), ctx(A))).status).toBe(200);
    const list = await (await GET(req("GET"), ctx(A))).json();
    expect(list.admins.map((a: { userId: string }) => a.userId)).toEqual(["user_plat_owner"]);
    expect(list.invitations.map((i: { email: string }) => i.email)).toEqual(["user_plat_unverified@seed.test"]);
  });

  it("removes an admin but never the owner or the last admin", async () => {
    await assign("user_plat_emp@seed.test");
    expect((await DELETE(req("DELETE", undefined, "?userId=user_plat_emp"), ctx(A))).status).toBe(200);
    expect(await roleOf("user_plat_emp")).toBe("member");
    expect(await code(await DELETE(req("DELETE", undefined, "?userId=user_plat_owner"), ctx(A)))).toBe("OWNER");
    await dbUnscoped.member.updateMany({ where: { organizationId: A, userId: "user_plat_owner" }, data: { role: "admin" } });
    expect(await code(await DELETE(req("DELETE", undefined, "?userId=user_plat_owner"), ctx(A)))).toBe("LAST_ADMIN");
  });

  it("deletes an organization with all its rows, leaving other organizations and accounts alone", async () => {
    for (const organizationId of [A, B]) {
      const employee = await dbUnscoped.employee.create({
        data: { organizationId, empCode: "P1", firstName: "P", lastName: "T", email: "p@t.test", joinDate: new Date() },
      });
      const leaveType = await dbUnscoped.leaveType.create({ data: { organizationId, name: "Casual", code: "CL", annualQuota: 12 } });
      await dbUnscoped.leaveRequest.create({
        data: { organizationId, employeeId: employee.id, leaveTypeId: leaveType.id, fromDate: new Date(), toDate: new Date(), days: 1, reason: "x" },
      });
    }
    await assign("user_plat_new@seed.test"); // creates the trial subscription
    await dbUnscoped.session.create({
      data: { id: "sess_plat", token: "sess_plat", userId: "user_plat_emp", activeOrganizationId: A, expiresAt: new Date(Date.now() + 60_000) },
    });

    expect(await code(await DELETE_ORG(req("DELETE", { confirmName: "plat" }), ctx(A)))).toBe("NAME_MISMATCH");
    expect(deletedPrefixes).toEqual([]);
    expect(await code(await DELETE_ORG(req("DELETE", { confirmName: "Plat A" }), ctx(A)))).toBe("ORG_ACTIVE");
    await dbUnscoped.subscription.update({ where: { organizationId: A }, data: { status: "DEACTIVATED" } });

    const res = await DELETE_ORG(req("DELETE", { confirmName: "Plat A" }), ctx(A));
    expect(await res.json()).toEqual({ ok: true, filesDeleted: true });
    expect(deletedPrefixes).toEqual([`orgs/${A}/`]);

    const tables = Object.fromEntries(
      await Promise.all(
        tenantModels.map(async (m) => {
          const [{ n }] = await dbUnscoped.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${m}" WHERE "organizationId" = $1`, A);
          return [m, n] as const;
        }),
      ),
    );
    expect(Object.entries(tables).filter(([, n]) => n !== 0)).toEqual([]);
    expect(await dbUnscoped.organization.findUnique({ where: { id: A } })).toBeNull();
    expect((await dbUnscoped.session.findUnique({ where: { id: "sess_plat" } }))?.activeOrganizationId).toBeNull();
    expect(await dbUnscoped.user.count({ where: { id: { in: USERS } } })).toBe(USERS.length);
    expect(await dbUnscoped.leaveRequest.count({ where: { organizationId: B } })).toBe(1);
    expect((await DELETE_ORG(req("DELETE", { confirmName: "Plat A" }), ctx(A))).status).toBe(404);
  });
});
