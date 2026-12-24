import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-1234";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
vi.mock("../email/auth", () => ({ sendOrganizationInvitation: async () => true, sendEmailVerification: async () => {}, sendPasswordReset: async () => {} }));

import { auth } from "../auth";
import { dbUnscoped } from "../prisma";
import { deleteUsers, seedMembers } from "./seed-org";

const A = "org_test_actauthA";
const B = "org_test_actauthB";
const USERS = ["user_aa_one", "user_aa_two", "user_aa_new"];
const PASSWORD = "correct horse battery";

/** Better Auth's real endpoints, as a browser calls them. */
async function call(path: string, body: unknown, cookie = "") {
  const res = await auth.handler(
    new Request(`http://localhost:3000/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie },
      body: JSON.stringify(body),
    }),
  );
  return { status: res.status, cookie: res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") };
}
const signIn = (userId: string) => call("/sign-in/email", { email: `${userId}@seed.test`, password: PASSWORD });
const log = async (organizationId: string) =>
  (await dbUnscoped.activityLog.findMany({ where: { organizationId }, orderBy: { createdAt: "asc" } })).map((r) => `${r.actorName}: ${r.summary}`);

describe.skipIf(!process.env.DATABASE_URL)("activity recorded by Better Auth", () => {
  const cleanup = async () => {
    const where = { organizationId: { in: [A, B] } };
    await dbUnscoped.activityLog.deleteMany({ where });
    await dbUnscoped.subscription.deleteMany({ where });
    await dbUnscoped.organization.deleteMany({ where: { id: { in: [A, B] } } });
    await deleteUsers(USERS);
  };
  beforeAll(async () => {
    await cleanup();
    await seedMembers(A, { user_aa_one: "owner", user_aa_two: "member" });
    await seedMembers(B, { user_aa_two: "member" });
    await dbUnscoped.user.create({ data: { id: "user_aa_new", name: "user_aa_new", email: "user_aa_new@seed.test", emailVerified: true } });
    const password = await hashPassword(PASSWORD);
    for (const userId of USERS) await dbUnscoped.account.create({ data: { id: randomUUID(), accountId: userId, providerId: "credential", userId, password } });
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  it("records sign-ins, opening an organization, invitations and member changes", async () => {
    const one = await signIn("user_aa_one");
    expect(one.status).toBe(200);
    expect(await log(A)).toEqual(["user_aa_one: Signed in"]);

    // In two organizations: recorded only in the one they open.
    const two = await signIn("user_aa_two");
    expect(await log(B)).toEqual([]);
    expect((await call("/organization/set-active", { organizationId: B }, two.cookie)).status).toBe(200);
    expect(await log(B)).toEqual(["user_aa_two: Opened the organization"]);

    await dbUnscoped.invitation.create({
      data: { id: "inv_aa", organizationId: A, email: "user_aa_new@seed.test", role: "member", inviterId: "user_aa_one", expiresAt: new Date(Date.now() + 60_000) },
    });
    const added = await signIn("user_aa_new");
    expect((await call("/organization/accept-invitation", { invitationId: "inv_aa" }, added.cookie)).status).toBe(200);

    const member = await dbUnscoped.member.findFirstOrThrow({ where: { organizationId: A, userId: "user_aa_two" } });
    expect((await call("/organization/update-member-role", { memberId: member.id, role: "manager", organizationId: A }, one.cookie)).status).toBe(200);
    // Refused, even to the owner (the app has its own route): nothing recorded.
    expect((await call("/organization/remove-member", { memberIdOrEmail: member.id, organizationId: A }, added.cookie)).status).toBeGreaterThanOrEqual(400);
    expect((await call("/organization/remove-member", { memberIdOrEmail: member.id, organizationId: A }, one.cookie)).status).toBeGreaterThanOrEqual(400);
    expect((await call("/organization/leave", { organizationId: A }, added.cookie)).status).toBe(200);

    expect(await log(A)).toEqual([
      "user_aa_one: Signed in",
      "user_aa_new: Accepted their invitation and joined the organization",
      "user_aa_one: Changed user_aa_two's organization role to manager",
      "user_aa_new: Left the organization",
    ]);
  });
});
