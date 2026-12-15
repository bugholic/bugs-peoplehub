import { cache } from "react";
import { db } from "./db";
import { notFound } from "./errors";
import type { Permission } from "./permissions";
import type { Session } from "./session";

/**
 * Who can see whom (L1 visibility).
 *
 * The reporting hierarchy is visible one level in each direction only: a person sees
 * themselves, their reporting manager and their direct reports. With E1 -> E2 -> E3
 * (E1 manages E2, E2 manages E3), E1 sees E2 but not E3, and E3 sees E2 but not E1.
 * Applies to the Organization Chart, the directory, profiles and every "reporting manager" link.
 *
 * Holders of an organization-wide permission (HR, admins) see everyone: their job
 * needs the whole organization, so `employees.view_all` doesn't have to be ticked on
 * every existing HR role separately.
 */
const ORG_WIDE: readonly Permission[] = [
  "employees.view_all",
  "employees.view_inactive",
  "employees.create",
  "employees.edit",
  "employees.view_sensitive",
  "employees.edit_sensitive",
  "employees.deactivate",
  "leave.approve_all",
  "leave.adjust_balances",
  "attendance.approve_all",
  "attendance.remote_approve",
  "attendance.report_all",
  "attendance.edit",
];

export const seesWholeOrganization = (s: Pick<Session, "permissions">) => s.permissions.some((p) => ORG_WIDE.includes(p));

/** Everyone (`all`) or exactly these employee ids: self, reporting manager, direct reports. */
export type Visibility = { all: true } | { all: false; ids: ReadonlySet<string>; managerId: string | null };

const limitedFor = cache(async (employeeId: string): Promise<Visibility> => {
  const [me, reports] = await Promise.all([
    db.employee.findUnique({ where: { id: employeeId }, select: { reportingManagerId: true } }),
    db.employee.findMany({ where: { reportingManagerId: employeeId }, select: { id: true } }),
  ]);
  const managerId = me?.reportingManagerId ?? null;
  const ids = new Set([employeeId, ...reports.map((r) => r.id)]);
  if (managerId) ids.add(managerId);
  return { all: false, ids, managerId };
});

/** Memoised per request. */
export async function visibilityFor(s: Pick<Session, "employeeId" | "permissions">): Promise<Visibility> {
  return seesWholeOrganization(s) ? { all: true } : limitedFor(s.employeeId);
}

export const canSee = (v: Visibility, employeeId: string) => v.all || v.ids.has(employeeId);

/** 404 (not 403, so existence isn't confirmed) unless the viewer may see this employee. */
export async function assertCanSeeEmployee(s: Pick<Session, "employeeId" | "permissions">, employeeId: string) {
  if (!canSee(await visibilityFor(s), employeeId)) throw notFound("Employee");
}

/** Prisma filter limiting an employee query to the viewer's visible set (empty = no limit). */
export function visibleWhere(v: Visibility): { id?: { in: string[] } } {
  return v.all ? {} : { id: { in: [...v.ids] } };
}

/** A manager reference the viewer may see, else null (e.g. your manager's own manager). */
export function visibleManager<T extends string | { id: string } | null>(v: Visibility, manager: T): T | null {
  if (manager === null) return null;
  const id = typeof manager === "string" ? manager : manager.id;
  return canSee(v, id) ? manager : null;
}
