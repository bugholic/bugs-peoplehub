import type { Prisma } from "@/generated/prisma/client";
import type { ActivityAction, ActivityChange, ActivitySource } from "./activity-catalog";
import { dbUnscoped } from "./prisma";

/**
 * Writing activity log rows (see src/lib/activity.ts, which most code uses). Apart so that src/lib/auth.ts can
 * record sign-ins and invitations: activity.ts needs db.ts, which needs the request identity, which needs auth.ts.
 */

export type ActivityEntry = {
  action: ActivityAction;
  /** Reads after the actor's name: "Approved Ann Lee's Casual Leave". */
  summary: string;
  /** The employee it's about, when there is one; else the thing changed. */
  target?: { id?: string | null; name: string } | null;
  changes?: ActivityChange[];
};

type Actor = { id?: string | null; name: string };

/** For code with no Session (auth hooks, provisioning, platform console, jobs). Routes use logActivity(). */
export async function recordActivity(organizationId: string, actor: Actor, source: ActivitySource, entry: ActivityEntry): Promise<void> {
  try {
    await dbUnscoped.activityLog.create({
      data: {
        organizationId,
        actorId: actor.id ?? null,
        actorName: actor.name,
        source,
        action: entry.action,
        targetId: entry.target?.id ?? null,
        targetName: entry.target?.name ?? null,
        summary: entry.summary,
        changes: entry.changes?.length ? (entry.changes as Prisma.InputJsonValue) : undefined,
      },
      select: { id: true },
    });
  } catch (err) {
    console.error("activity log write failed", organizationId, entry.action, err);
  }
}

export const personName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`.trim();

export const employeeTarget = (e: { id: string; firstName: string; lastName: string }) => ({ id: e.id, name: personName(e) });

/** How a member is named: their employee record when they have one, else their account. */
export async function memberTarget(organizationId: string, userId: string): Promise<{ id: string | null; name: string }> {
  const employee = await dbUnscoped.employee.findFirst({
    where: { organizationId, clerkUserId: userId },
    select: { id: true, firstName: true, lastName: true },
  });
  if (employee) return employeeTarget(employee);
  const user = await dbUnscoped.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
  return { id: null, name: user?.name || user?.email || "Unknown user" };
}

/** Records something an auth user did in an organization, for code with no Session. Never throws. */
export async function logUserActivity(organizationId: string, userId: string, entry: ActivityEntry): Promise<void> {
  try {
    await recordActivity(organizationId, await memberTarget(organizationId, userId), "APP", entry);
  } catch (err) {
    console.error("activity log write failed", organizationId, entry.action, err);
  }
}
