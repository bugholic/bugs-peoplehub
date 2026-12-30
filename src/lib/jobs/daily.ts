import { escalateStaleApprovals } from "../approvals";
import { remindPendingApprovals } from "./approval-reminders";
import { forEachOrganization } from "./run";
import { autoCloseOpenSessions, autoLogoutAfterShift, flagMissingAttendance } from "./attendance";
import { pruneIdempotentRequests } from "../idempotency";
import { remindTodaysEvents } from "./event-reminders";

/**
 * Everything the daily cron runs, per organization, in order:
 *  1. escalation (T12): repair requests stuck on deactivated approvers, move stale ones up;
 *  2. reminders (T11): digest of what's pending, so it reflects step 1's new approvers;
 *  3. attendance (T16): force-logout sessions open 6h past the shift end, close forgotten check-outs,
 *     then flag last working day's missing attendance;
 *  4. events: one digest of today's birthdays and work anniversaries for people who can post announcements;
 *  5. housekeeping: prune the mobile sync Idempotency-Key ledger.
 */
export async function runDailyJobs(now = new Date()) {
  return forEachOrganization("daily", async (organizationId) => {
    const { repaired, escalated } = await escalateStaleApprovals(now);
    const reminded = await remindPendingApprovals(organizationId, now);
    const autoLoggedOut = await autoLogoutAfterShift(now);
    const autoClosed = await autoCloseOpenSessions(now);
    const missing = await flagMissingAttendance(now);
    const eventsReminded = await remindTodaysEvents(organizationId, now);
    const idempotencyPruned = await pruneIdempotentRequests(now);
    return { repaired, escalated, reminded, autoLoggedOut, autoClosed, missing, eventsReminded, idempotencyPruned };
  });
}
