import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, deleteMany, updateMany } = vi.hoisted(() => ({ findMany: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() }));
vi.mock("../db", () => ({ db: { pushDevice: { findMany } }, dbUnscoped: { pushDevice: { deleteMany, updateMany } } }));

import { pushNotifications } from "../push";
import { pushDeviceSchema } from "../validators";

const device = (id: string, extra = {}) => ({ id, organizationId: "org_1", employeeId: `emp_${id}`, token: `ExponentPushToken[${id}]`, lastTicketId: null, lastSentAt: null, ...extra });
const created = (...ids: string[]) => ids.map((id) => ({ id: `n_${id}`, recipientId: `emp_${id}` }));
const answer = (data: unknown) => new Response(JSON.stringify({ data }));
const fetchMock = vi.fn<typeof fetch>();
const bodyOf = (call: number) => JSON.parse(String(fetchMock.mock.calls[call][1]?.body));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("pushNotifications", () => {
  it("sends each phone its own notification id and stores the ticket", async () => {
    findMany.mockResolvedValue([device("a"), device("b")]);
    fetchMock.mockResolvedValue(answer([{ status: "ok", id: "t_a" }, { status: "ok", id: "t_b" }]));
    await pushNotifications(created("a", "b"), { title: "Leave approved", body: "x".repeat(900), link: "/leave" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const messages = bodyOf(0);
    expect(messages.map((m: { to: string }) => m.to)).toEqual(["ExponentPushToken[a]", "ExponentPushToken[b]"]);
    expect(messages[1].data).toEqual({ notificationId: "n_b", link: "/leave", organizationId: "org_1" });
    expect(messages[0].body).toHaveLength(500);
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "a" }, data: expect.objectContaining({ lastTicketId: "t_a" }) }));
  });

  it("doesn't call Expo when nobody has a phone registered", async () => {
    findMany.mockResolvedValue([]);
    await pushNotifications(created("a"), { title: "x" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forgets a phone whose ticket or earlier receipt says the app is gone", async () => {
    const sent = { lastTicketId: "old", lastSentAt: new Date(Date.now() - 60 * 60_000) };
    findMany.mockResolvedValue([device("gone", sent), device("dead"), device("ok")]);
    const gone = { status: "error", details: { error: "DeviceNotRegistered" } };
    fetchMock.mockResolvedValueOnce(answer({ old: gone })).mockResolvedValueOnce(answer([gone, { status: "ok", id: "t" }]));
    await pushNotifications(created("gone", "dead", "ok"), { title: "x" });

    expect(bodyOf(0)).toEqual({ ids: ["old"] });
    expect(bodyOf(1)).toHaveLength(2);
    expect(deleteMany).toHaveBeenNthCalledWith(1, { where: { id: { in: ["gone"] } } });
    expect(deleteMany).toHaveBeenNthCalledWith(2, { where: { id: { in: ["dead"] } } });
  });

  it("never throws: not on an Expo outage, nor before the migration has run", async () => {
    findMany.mockResolvedValueOnce([device("a")]);
    fetchMock.mockRejectedValue(new Error("down"));
    await expect(pushNotifications(created("a"), { title: "x" })).resolves.toBeUndefined();
    findMany.mockRejectedValueOnce(new Error("relation does not exist"));
    await expect(pushNotifications(created("a"), { title: "x" })).resolves.toBeUndefined();
  });
});

it("accepts only Expo push tokens", () => {
  expect(pushDeviceSchema.safeParse({ token: "ExponentPushToken[abc-1_2]", platform: "android" }).success).toBe(true);
  expect(pushDeviceSchema.safeParse({ token: "fcm-token", platform: "android" }).success).toBe(false);
});
