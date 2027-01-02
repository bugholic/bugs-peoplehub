import { after } from "next/server";
import { db, dbUnscoped } from "./db";

/**
 * Push notifications to the mobile app through Expo's push service, which hands them to FCM / APNs.
 * `notify()` (src/lib/notifications.ts) is the only caller. EXPO_ACCESS_TOKEN is needed only when
 * "enhanced push security" is on for the Expo project.
 */
const SEND_URL = "https://exp.host/--/api/v2/push/send";
const RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
/** Expo's limit per request. */
const BATCH = 100;
const TIMEOUT_MS = 10_000;
/** Receipts are ready after about 15 minutes and are dropped after 24 hours. */
const RECEIPT_READY_MS = 15 * 60_000;
const RECEIPT_GONE_MS = 24 * 60 * 60_000;
/** Must match the channel the app creates (mobile/src/lib/push.ts). */
const ANDROID_CHANNEL = "default";
/** FCM / APNs refuse payloads over 4 KB. */
const MAX_BODY = 500;

type Device = { id: string; organizationId: string; employeeId: string; token: string; lastTicketId: string | null; lastSentAt: Date | null };
type Ticket = { status: "ok" | "error"; id?: string; message?: string; details?: { error?: string } };
type PushContent = { title: string; body?: string | null; link?: string | null };

async function expo<T>(url: string, body: unknown): Promise<T> {
  const token = process.env.EXPO_ACCESS_TOKEN;
  const res = await fetch(url, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Expo push answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return ((await res.json()) as { data: T }).data;
}

const clip = (text: string) => (text.length > MAX_BODY ? `${text.slice(0, MAX_BODY - 1)}…` : text);
const forget = (ids: string[]) => (ids.length ? dbUnscoped.pushDevice.deleteMany({ where: { id: { in: ids } } }) : null);

/**
 * Reads the receipts of each phone's previous push. An uninstalled app only shows up there
 * (DeviceNotRegistered), as do wrong FCM credentials. Returns the devices still worth sending to.
 */
async function dropDeadDevices(devices: Device[]): Promise<Device[]> {
  const now = Date.now();
  const due = devices.filter((d) => {
    const age = d.lastSentAt ? now - d.lastSentAt.getTime() : 0;
    return d.lastTicketId && age > RECEIPT_READY_MS && age < RECEIPT_GONE_MS;
  });
  if (due.length === 0) return devices;
  try {
    const receipts = await expo<Record<string, Ticket>>(RECEIPTS_URL, { ids: due.slice(0, 1000).map((d) => d.lastTicketId) });
    const dead = new Set<string>();
    for (const d of due) {
      const receipt = receipts[d.lastTicketId!];
      if (receipt?.status !== "error") continue;
      if (receipt.details?.error === "DeviceNotRegistered") dead.add(d.id);
      else console.error("push not delivered", receipt.details?.error, receipt.message);
    }
    await forget([...dead]);
    return devices.filter((d) => !dead.has(d.id));
  } catch (err) {
    console.error("push receipts failed", err);
    return devices;
  }
}

async function send(devices: Device[], notificationIds: Map<string, string>, n: PushContent) {
  const live = await dropDeadDevices(devices);
  for (let i = 0; i < live.length; i += BATCH) {
    const batch = live.slice(i, i + BATCH);
    try {
      const tickets = await expo<Ticket[]>(
        SEND_URL,
        batch.map((d) => ({
          to: d.token,
          title: n.title,
          ...(n.body ? { body: clip(n.body) } : {}),
          data: { notificationId: notificationIds.get(d.employeeId), link: n.link ?? null, organizationId: d.organizationId },
          sound: "default",
          priority: "high",
          channelId: ANDROID_CHANNEL,
        })),
      );
      const dead: string[] = [];
      const sentAt = new Date();
      for (const [index, ticket] of tickets.entries()) {
        const device = batch[index];
        if (ticket.status === "ok") {
          await dbUnscoped.pushDevice.updateMany({ where: { id: device.id }, data: { lastTicketId: ticket.id ?? null, lastSentAt: sentAt } });
        } else if (ticket.details?.error === "DeviceNotRegistered") dead.push(device.id);
        else console.error("push refused", ticket.details?.error, ticket.message);
      }
      await forget(dead);
    } catch (err) {
      console.error("push failed", err);
    }
  }
}

/**
 * Pushes one notification to every phone its recipients are signed in on. Best effort, never throws.
 * Devices are read now, while the tenant context is bound; sending runs after the response.
 */
export async function pushNotifications(created: readonly { id: string; recipientId: string }[], n: PushContent): Promise<void> {
  try {
    const devices = await db.pushDevice.findMany({
      where: {
        employeeId: { in: created.map((c) => c.recipientId) },
        employee: { status: "ACTIVE" },
        session: { expiresAt: { gt: new Date() } },
      },
      select: { id: true, organizationId: true, employeeId: true, token: true, lastTicketId: true, lastSentAt: true },
    });
    if (devices.length === 0) return;
    const ids = new Map(created.map((c) => [c.recipientId, c.id]));
    const run = () => send(devices, ids, n);
    try {
      after(run);
    } catch {
      await run(); // no request scope (scripts, tests)
    }
  } catch (err) {
    console.error("push notification failed", err);
  }
}

/**
 * Points a phone at the signed-in person, whoever it belonged to before: one row for each organization they are
 * a member of and have an employee record in, so all of them can push to it.
 */
export async function registerPushDevice(
  owner: { userId: string; organizationId: string; employeeId: string; sessionId: string },
  device: { token: string; platform: "android" | "ios" },
): Promise<void> {
  const { userId, sessionId, organizationId, employeeId } = owner;
  // Unscoped on purpose: this spans the person's organizations, and the token may belong to someone else's.
  const memberships = await dbUnscoped.member.findMany({ where: { userId }, select: { organizationId: true } });
  const elsewhere = await dbUnscoped.employee.findMany({
    where: { clerkUserId: userId, organizationId: { in: memberships.map((m) => m.organizationId), not: organizationId } },
    select: { id: true, organizationId: true },
  });
  const owners = [{ organizationId, employeeId }, ...elsewhere.map((e) => ({ organizationId: e.organizationId, employeeId: e.id }))];
  await dbUnscoped.$transaction([
    dbUnscoped.pushDevice.deleteMany({ where: { token: device.token, employeeId: { notIn: owners.map((o) => o.employeeId) } } }),
    ...owners.map((o) =>
      dbUnscoped.pushDevice.upsert({
        where: { token_employeeId: { token: device.token, employeeId: o.employeeId } },
        create: { ...o, sessionId, ...device },
        update: { sessionId, platform: device.platform },
      }),
    ),
  ]);
}
