import { employeeTargetById, logSystemActivity } from "./activity";
import { currentOrganizationId, db } from "./db";
import { employeesWithPermission } from "./access-roles";
import { notify } from "./notifications";
import { formatDate } from "./dates";

/**
 * Who decides a request (docs/TODO.md T12).
 *
 * A request's `approverId` is the person it's waiting on; null means the HR queue
 * (everyone holding `<module>.approve_all`). It's resolved from the *current* reporting
 * line: the applicant's direct (L1) manager when they're active and signed up, else the HR
 * queue. Being the reporting manager is what grants approve rights (REPORTING_MANAGER_PERMISSIONS
 * in src/lib/permissions.ts), so their role isn't checked here. Requests never go to a skip-level
 * manager: visibility is one level only (src/lib/visibility.ts), so E1 never sees the
 * requests of E3 who reports to E2. It's re-resolved when the reporting line changes or
 * the approver is deactivated, and moved to HR when a request sits undecided too long.
 */

export type ApprovalModule = "leave" | "attendance";

/** Can this person act on requests from their direct reports? They must be active and have a login. */
export const canDecide = (m: { status: "ACTIVE" | "INACTIVE"; clerkUserId: string | null }) => m.status === "ACTIVE" && !!m.clerkUserId;

/**
 * Approver for a new request from `applicantId`: their direct manager, else null (HR queue).
 * Deliberately one level only: no walking up the reporting line.
 */
export async function resolveApprover(applicantId: string): Promise<string | null> {
  const applicant = await db.employee.findUnique({
    where: { id: applicantId },
    select: { reportingManager: { select: { id: true, status: true, clerkUserId: true } } },
  });
  const manager = applicant?.reportingManager;
  return manager && manager.id !== applicantId && canDecide(manager) ? manager.id : null;
}

// ---------- Moving pending requests ----------

type Moved = {
  kind: "leave" | "regularization";
  requestId: string;
  applicant: string;
  summary: string;
  to: string | null;
  /** Combined leave parts share a group: announced once. */
  group?: string | null;
};

const fullName = (e: { firstName: string; lastName: string }) => `${e.firstName} ${e.lastName}`;
const leaveSummary = (r: { employee: { firstName: string; lastName: string }; leaveType: { name: string }; groupId: string | null }) =>
  `${fullName(r.employee)}'s ${r.groupId ? "combined leave" : r.leaveType.name} request`;
const regSummary = (r: { employee: { firstName: string; lastName: string }; date: Date }) =>
  `${fullName(r.employee)}'s attendance correction for ${formatDate(r.date)}`;

async function announce(moves: Moved[], why: string) {
  if (moves.length === 0) return;
  const organizationId = await currentOrganizationId();
  const hr = new Map<ApprovalModule, Promise<string[]>>();
  const hrFor = (m: ApprovalModule) => {
    if (!hr.has(m)) hr.set(m, employeesWithPermission(organizationId, m === "leave" ? "leave.approve_all" : "attendance.approve_all"));
    return hr.get(m)!;
  };
  const seen = new Set<string>();
  for (const m of moves) {
    const key = `${m.to}|${m.group ?? m.requestId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const approver = m.to ? (await employeeTargetById(m.to)).name : "HR";
    await logSystemActivity({
      action: m.kind === "leave" ? "leave.approval_moved" : "attendance.approval_moved",
      target: await employeeTargetById(m.applicant),
      summary: `Moved ${m.summary} to ${approver} for approval. ${why}`,
    });
    const approvalModule: ApprovalModule = m.kind === "leave" ? "leave" : "attendance";
    const to = m.to ? [m.to] : await hrFor(approvalModule);
    await notify(
      to.filter((id) => id !== m.applicant),
      {
        type: "APPROVAL_ASSIGNED",
        title: `${m.summary} now needs your approval`,
        body: why,
        link: m.kind === "leave" ? "/leave?tab=Approvals" : "/attendance?tab=Regularizations",
      },
    );
  }
}

const pendingInclude = { employee: { select: { firstName: true, lastName: true } } } as const;

/**
 * Re-resolves the approver of every pending leave and regularization request from these
 * applicants (after a reporting-line change or a deactivation) and notifies whoever now
 * has them. Returns how many requests moved.
 */
export async function reassignPendingApprovals(applicantIds: readonly string[], why: string, now = new Date()): Promise<number> {
  if (applicantIds.length === 0) return 0;
  const where = { employeeId: { in: [...applicantIds] }, status: "PENDING" as const };
  const [leave, regs] = await Promise.all([
    db.leaveRequest.findMany({ where, include: { ...pendingInclude, leaveType: { select: { name: true } } } }),
    db.regularizationRequest.findMany({ where, include: pendingInclude }),
  ]);

  const approverOf = new Map<string, Promise<string | null>>();
  const resolveFor = (applicant: string) => {
    if (!approverOf.has(applicant)) approverOf.set(applicant, resolveApprover(applicant));
    return approverOf.get(applicant)!;
  };

  const moves: Moved[] = [];
  for (const r of leave) {
    const to = await resolveFor(r.employeeId);
    if (to === r.approverId) continue;
    await db.leaveRequest.update({ where: { id: r.id }, data: { approverId: to, approverAssignedAt: now } });
    moves.push({ kind: "leave", requestId: r.id, applicant: r.employeeId, to, summary: leaveSummary(r), group: r.groupId });
  }
  for (const r of regs) {
    const to = await resolveFor(r.employeeId);
    if (to === r.approverId) continue;
    await db.regularizationRequest.update({ where: { id: r.id }, data: { approverId: to, approverAssignedAt: now } });
    moves.push({
      kind: "regularization",
      requestId: r.id,
      applicant: r.employeeId,
      to,
      summary: regSummary(r),
    });
  }
  await announce(moves, why);
  return moves.length;
}

/** Days a request may wait on one approver before moving up. Override with APPROVAL_ESCALATION_DAYS. */
export function escalationDays(): number {
  const n = Number(process.env.APPROVAL_ESCALATION_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 3;
}

/**
 * For the current organization (call inside runAsOrganization from a job):
 *  1. repairs requests waiting on someone who has since been deactivated;
 *  2. moves requests undecided by their approver for `days` to the HR queue (never to a
 *     skip-level manager, who must not see them), restarting the clock.
 * Returns counts of each.
 */
export async function escalateStaleApprovals(now = new Date(), days = escalationDays()) {
  const stuck = await Promise.all([
    db.leaveRequest.findMany({ where: { status: "PENDING", approver: { status: "INACTIVE" } }, select: { employeeId: true } }),
    db.regularizationRequest.findMany({ where: { status: "PENDING", approver: { status: "INACTIVE" } }, select: { employeeId: true } }),
  ]);
  const repaired = await reassignPendingApprovals(
    [...new Set(stuck.flat().map((r) => r.employeeId))],
    "The previous approver is no longer active.",
    now,
  );

  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const stale = { status: "PENDING" as const, approverId: { not: null }, approverAssignedAt: { lte: cutoff } };
  const [leave, regs] = await Promise.all([
    db.leaveRequest.findMany({ where: stale, include: { ...pendingInclude, leaveType: { select: { name: true } } } }),
    db.regularizationRequest.findMany({ where: stale, include: pendingInclude }),
  ]);

  const to = null; // HR queue
  const moves: Moved[] = [];
  for (const r of leave) {
    await db.leaveRequest.update({ where: { id: r.id }, data: { approverId: to, approverAssignedAt: now } });
    moves.push({ kind: "leave", requestId: r.id, applicant: r.employeeId, to, summary: leaveSummary(r), group: r.groupId });
  }
  for (const r of regs) {
    await db.regularizationRequest.update({ where: { id: r.id }, data: { approverId: to, approverAssignedAt: now } });
    moves.push({
      kind: "regularization",
      requestId: r.id,
      applicant: r.employeeId,
      to,
      summary: regSummary(r),
    });
  }
  await announce(moves, `Escalated: no decision after ${days} day${days === 1 ? "" : "s"}.`);
  return { repaired, escalated: moves.length };
}

/**
 * Keeps pending approvals routed correctly after an employee record changes:
 *  - their manager changed -> their own pending requests are re-resolved;
 *  - they were deactivated -> requests waiting on them are re-resolved.
 * Best effort: logged, never thrown, so it can't fail the employee update itself.
 */
export async function onEmployeeChanged(employeeId: string, change: { managerChanged: boolean; deactivated: boolean }) {
  try {
    let moved = 0;
    if (change.managerChanged) moved += await reassignPendingApprovals([employeeId], "Their reporting manager changed.");
    if (change.deactivated) {
      const waiting = await Promise.all([
        db.leaveRequest.findMany({ where: { status: "PENDING", approverId: employeeId }, select: { employeeId: true } }),
        db.regularizationRequest.findMany({ where: { status: "PENDING", approverId: employeeId }, select: { employeeId: true } }),
      ]);
      moved += await reassignPendingApprovals([...new Set(waiting.flat().map((r) => r.employeeId))], "The previous approver is no longer active.");
    }
    return moved;
  } catch (err) {
    console.error("reassigning approvals failed for", employeeId, err);
    return 0;
  }
}
