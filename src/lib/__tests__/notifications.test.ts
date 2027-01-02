import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const ORG = "org_test_notifications";
vi.mock("../request-auth", () => ({ getRequestIdentity: async () => ({ organizationId: ORG }) }));

import { db, dbUnscoped, runAsOrganization } from "../db";
import { listNotifications, markNotificationsRead, notify, unreadNotificationCount } from "../notifications";
import { registerPushDevice } from "../push";

const USER = "user_test_notifications";

async function cleanup() {
  const where = { organizationId: ORG };
  await dbUnscoped.notification.deleteMany({ where });
  await dbUnscoped.employee.deleteMany({ where });
  await dbUnscoped.user.deleteMany({ where: { id: USER } });
}

// Needs a real Postgres (DATABASE_URL); skipped otherwise. Uses a throwaway org and cleans up after itself.
describe.skipIf(!process.env.DATABASE_URL)("notifications (T7, against the DB)", () => {
  let a: string;
  let b: string;
  let actor: string;

  beforeAll(async () => {
    await cleanup();
    const mk = async (n: string) =>
      (await db.employee.create({ data: { empCode: n, firstName: n, lastName: "T", email: `${n}@t.test`, joinDate: new Date() } })).id;
    [a, b, actor] = [await mk("NA"), await mk("NB"), await mk("NX")];
  });
  afterAll(async () => {
    await cleanup();
    await dbUnscoped.$disconnect();
  });

  it("notifies each distinct recipient once, skipping nulls and the actor", async () => {
    const n = await notify([a, a, null, undefined, b, actor], { type: "LEAVE_SUBMITTED", title: "New leave request", link: "/leave", actorId: actor });
    expect(n).toBe(2);
    expect(await unreadNotificationCount(actor)).toBe(0);
  });

  it("lists newest first with the actor and an unread count", async () => {
    await notify([a], { type: "LEAVE_APPROVED", title: "Leave approved", actorId: actor });
    const res = await listNotifications(a);
    expect(res.unreadCount).toBe(2);
    expect(res.items.map((i) => i.title)).toEqual(["Leave approved", "New leave request"]);
    expect(res.items[0].actor?.id).toBe(actor);
  });

  it("marks only the recipient's own notifications read", async () => {
    const [theirs] = (await listNotifications(b)).items;
    expect(await markNotificationsRead(a, [theirs.id])).toBe(0); // someone else's id: no effect
    expect(await unreadNotificationCount(b)).toBe(1);

    const [newest] = (await listNotifications(a)).items;
    expect(await markNotificationsRead(a, [newest.id])).toBe(1);
    expect(await unreadNotificationCount(a)).toBe(1);
    expect((await listNotifications(a, { unreadOnly: true })).items).toHaveLength(1);

    expect(await markNotificationsRead(a)).toBe(1); // all
    expect(await unreadNotificationCount(a)).toBe(0);
  });

  it("returns 0 instead of throwing when there's no one to notify", async () => {
    expect(await notify([actor], { type: "LEAVE_CANCELLED", title: "x", actorId: actor })).toBe(0);
  });

  it("pushes to a registered phone, moves it to a new owner, and stops when the session ends", async () => {
    const future = new Date(Date.now() + 3_600_000);
    await dbUnscoped.user.create({
      data: { id: USER, name: "N", email: "push@n.test", sessions: { create: { id: "sess_test_push", token: "tok_test_push", expiresAt: future } } },
    });
    const fetchMock = vi.fn(async () => Response.json({ data: [{ status: "ok", id: "ticket" }] }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const phone = { token: "ExponentPushToken[test-notifications]", platform: "android" as const };
      const send = (to: string) => notify([to], { type: "LEAVE_APPROVED", title: "Push", actorId: actor });
      await registerPushDevice({ userId: USER, organizationId: ORG, employeeId: a, sessionId: "sess_test_push" }, phone);
      await send(a);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await registerPushDevice({ userId: USER, organizationId: ORG, employeeId: b, sessionId: "sess_test_push" }, phone);
      await send(a);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await send(b);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await dbUnscoped.session.delete({ where: { id: "sess_test_push" } }); // signed out
      expect(await dbUnscoped.pushDevice.count({ where: { token: phone.token } })).toBe(0);
      await send(b);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("pushes to one phone from every organization of the login", async () => {
    const ORG2 = "org_test_notifications_2";
    const owner = { userId: USER, organizationId: ORG, sessionId: "sess_test_multi" };
    const phone = { token: "ExponentPushToken[test-multi-org]", platform: "android" as const };
    await dbUnscoped.user.deleteMany({ where: { id: USER } });
    await dbUnscoped.user.create({
      data: { id: USER, name: "N", email: "push@n.test", sessions: { create: { id: owner.sessionId, token: "tok_test_multi", expiresAt: new Date(Date.now() + 3_600_000) } } },
    });
    await dbUnscoped.organization.create({ data: { id: ORG2, name: "Second", slug: ORG2, createdAt: new Date() } });
    const fetchMock = vi.fn(async () => Response.json({ data: [{ status: "ok", id: "ticket" }] }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      await dbUnscoped.member.create({ data: { id: "mem_test_multi", organizationId: ORG2, userId: USER, role: "member", createdAt: new Date() } });
      const other = await dbUnscoped.employee.create({
        data: { organizationId: ORG2, empCode: "N2", firstName: "N2", lastName: "T", email: "push@n.test", clerkUserId: USER, joinDate: new Date() },
      });
      await registerPushDevice({ ...owner, employeeId: a }, phone);
      await registerPushDevice({ ...owner, employeeId: a }, phone); // every app start repeats it
      expect(await dbUnscoped.pushDevice.count({ where: { token: phone.token } })).toBe(2);

      await runAsOrganization(ORG2, () => notify([other.id], { type: "LEAVE_APPROVED", title: "Elsewhere" }));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(JSON.parse(String(init.body))[0].data.organizationId).toBe(ORG2);
    } finally {
      vi.unstubAllGlobals();
      await dbUnscoped.notification.deleteMany({ where: { organizationId: ORG2 } });
      await dbUnscoped.employee.deleteMany({ where: { organizationId: ORG2 } });
      await dbUnscoped.organization.deleteMany({ where: { id: ORG2 } });
    }
  });
});
