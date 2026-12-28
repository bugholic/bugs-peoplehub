import { after } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { currentOrganizationId, db, dbUnscoped } from "./db";
import { appOrigin, trySendEmail, type EmailMessage } from "./email";
import { currentSender, recordEmailOutcome } from "./email/settings";
import { notificationEmail } from "./email/templates";
import type { NotificationType } from "./notification-catalog";
import { NOTIFICATION_TYPES } from "./notification-catalog";
import { pushNotifications } from "./push";

export { NOTIFICATION_TYPES };
export type { NotificationType };

/**
 * In-app notifications. `notify()` is the single entry point that domain code calls;
 * it also emails each one with the organization's sender (Settings -> Email, else the server
 * default; src/lib/email/settings.ts, T9). Each organization can turn the email off per
 * notification type (Settings -> Email -> Emails sent; Organization.emailDisabledTypes).
 * The recipients' registered phones also get a push (src/lib/push.ts).
 */

export type NotifyInput = {
  type: NotificationType;
  title: string;
  body?: string | null;
  /** App path to open, e.g. "/leave". */
  link?: string | null;
  /** Who caused it; never notified about their own action. */
  actorId?: string | null;
};

/**
 * Creates one notification per distinct recipient, skipping null ids and the actor, and
 * emails (see emailNotification) and pushes it to them. Returns how many in-app notifications were made.
 * Best effort: a failure is logged, never thrown, so it can't undo or fail the
 * request that triggered it. Call it after the triggering write has committed.
 */
export async function notify(recipientIds: readonly (string | null | undefined)[], n: NotifyInput): Promise<number> {
  const recipients = [...new Set(recipientIds.filter((id): id is string => !!id && id !== n.actorId))];
  if (recipients.length === 0) return 0;
  try {
    const created = await db.notification.createManyAndReturn({
      data: recipients.map((recipientId) => ({
        recipientId,
        actorId: n.actorId ?? null,
        type: n.type,
        title: n.title,
        body: n.body ?? null,
        link: n.link ?? null,
      })),
      select: { id: true, recipientId: true },
    });
    await Promise.all([emailNotification(recipients, n), pushNotifications(created, n)]);
    return created.length;
  } catch (err) {
    console.error("notify failed", n.type, err);
    return 0;
  }
}

/**
 * The emails for one notification: to recipients who are active and have joined (a
 * directory-only record can't sign in to act on it). Built here, while the tenant context is
 * bound; the sending runs after the response via `after()`, so SMTP latency never slows the
 * request. Outside a request scope (tests, scripts) `after()` throws and they're sent inline.
 */
export async function notificationEmails(recipients: readonly string[], n: NotifyInput): Promise<EmailMessage[]> {
  const people = await db.employee.findMany({
    where: { id: { in: [...recipients] }, status: "ACTIVE", clerkUserId: { not: null } },
    select: { email: true },
  });
  if (people.length === 0) return [];
  const org = await dbUnscoped.organization.findUnique({ where: { id: await currentOrganizationId() }, select: { name: true } });
  const origin = appOrigin();
  return people.map((p) => notificationEmail({ to: p.email, title: n.title, body: n.body, link: n.link, organizationName: org?.name, origin }));
}

async function emailNotification(recipients: readonly string[], n: NotifyInput) {
  try {
    const sender = await currentSender();
    if (!sender) return;
    // Per-organization email switches (Settings -> Email): an action turned off still creates
    // the in-app notification above, but sends no email. A missing org row means all are on.
    const organizationId = await currentOrganizationId();
    const org = await dbUnscoped.organization.findUnique({ where: { id: organizationId }, select: { emailDisabledTypes: true } });
    if (org?.emailDisabledTypes.includes(n.type)) return;
    const messages = await notificationEmails(recipients, n);
    if (messages.length === 0) return;
    // Sequential: Gmail SMTP throttles bursts, and these are a handful per event.
    const send = async () => {
      let error: string | null = null;
      for (const m of messages) {
        const r = await trySendEmail(sender.config, m);
        if (!r.ok) error = r.error;
      }
      // Surface a broken sender on the Settings page, and clear it once delivery works again.
      if (sender.source === "organization" && error !== sender.lastError) await recordEmailOutcome(sender.organizationId, error);
    };
    try {
      after(send);
    } catch {
      await send();
    }
  } catch (err) {
    console.error("notification email failed", n.type, err);
  }
}

const include = { actor: { select: { id: true, firstName: true, lastName: true, photoUrl: true } } } satisfies Prisma.NotificationInclude;

function serialize(n: Prisma.NotificationGetPayload<{ include: typeof include }>) {
  return {
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link,
    read: n.readAt !== null,
    createdAt: n.createdAt.toISOString(),
    actor: n.actor ? { id: n.actor.id, name: `${n.actor.firstName} ${n.actor.lastName}`, photoUrl: n.actor.photoUrl } : null,
  };
}

export async function listNotifications(employeeId: string, opts: { unreadOnly?: boolean; limit?: number } = {}) {
  const [rows, unreadCount] = await Promise.all([
    db.notification.findMany({
      where: { recipientId: employeeId, ...(opts.unreadOnly ? { readAt: null } : {}) },
      include,
      orderBy: { createdAt: "desc" },
      take: opts.limit ?? 20,
    }),
    unreadNotificationCount(employeeId),
  ]);
  return { items: rows.map(serialize), unreadCount };
}

export const unreadNotificationCount = (employeeId: string) =>
  db.notification.count({ where: { recipientId: employeeId, readAt: null } });

/** Marks the given notifications (or all, when `ids` is omitted) read; only the recipient's own. */
export async function markNotificationsRead(employeeId: string, ids?: readonly string[]): Promise<number> {
  const { count } = await db.notification.updateMany({
    where: { recipientId: employeeId, readAt: null, ...(ids ? { id: { in: [...ids] } } : {}) },
    data: { readAt: new Date() },
  });
  return count;
}
