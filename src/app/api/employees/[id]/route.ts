import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { diffFields, employeeTarget, logActivity, logChanges, personName } from "@/lib/activity";
import { db } from "@/lib/db";
import { requireSession, requirePermission, route, readJson, notFound, forbidden, can } from "@/lib/authz";
import { badRequest, conflict } from "@/lib/errors";
import { employeeUpdateSchema, selfUpdateSchema } from "@/lib/validators";
import { toIsoDate } from "@/lib/dates";
import { assertRefsInOrg } from "@/lib/refs";
import { assertWithinEmployeeLimit } from "@/lib/subscription";
import { onEmployeeChanged } from "@/lib/approvals";
import { assertCanSeeEmployee, visibilityFor, visibleManager } from "@/lib/visibility";

type Ctx = { params: Promise<{ id: string }> };

function serialize<T extends { joinDate: Date; clerkUserId: string | null }>(e: T) {
  const { clerkUserId, ...rest } = e;
  // hasLogin: this person has joined the organization (the id itself stays server-side).
  return { ...rest, joinDate: toIsoDate(e.joinDate), hasLogin: clerkUserId !== null };
}

const detail = {
  id: true,
  empCode: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  photoUrl: true,
  joinDate: true,
  status: true,
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, name: true } },
  location: { select: { id: true, name: true } },
  shift: { select: { id: true, name: true, startTime: true, endTime: true } },
  reportingManager: { select: { id: true, firstName: true, lastName: true } },
  clerkUserId: true,
} as const;

const LOGGED_FIELDS = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  joinDate: "Join date",
  status: "Status",
  department: "Department",
  designation: "Designation",
  location: "Location",
  shift: "Shift",
  reportingManager: "Reporting manager",
};

/** The record as the activity log shows it: names instead of ids. */
const loggedView = (e: Prisma.EmployeeGetPayload<{ select: typeof detail }>) => ({
  ...e,
  status: e.status === "ACTIVE" ? "Active" : "Inactive",
  department: e.department?.name,
  designation: e.designation?.name,
  location: e.location?.name,
  shift: e.shift?.name,
  reportingManager: e.reportingManager && personName(e.reportingManager),
});

/** Refuses a manager who is the employee or anywhere below them in the reporting line. */
async function assertNoReportingCycle(employeeId: string, managerId: string) {
  const seen = new Set<string>();
  for (let cur: string | null = managerId; cur && !seen.has(cur); ) {
    if (cur === employeeId) throw badRequest("An employee can't report to themselves or to someone who reports to them", "REPORTING_CYCLE");
    seen.add(cur);
    const row: { reportingManagerId: string | null } | null = await db.employee.findUnique({ where: { id: cur }, select: { reportingManagerId: true } });
    cur = row?.reportingManagerId ?? null;
  }
}

export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  await assertCanSeeEmployee(session, id);
  const employee = await db.employee.findUnique({ where: { id }, select: detail });
  if (!employee) throw notFound("Employee");
  // Viewing your own manager doesn't reveal *their* manager (L1 visibility).
  const reportingManager = visibleManager(await visibilityFor(session), employee.reportingManager);
  return NextResponse.json(serialize({ ...employee, reportingManager }));
});

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const existing = await db.employee.findUnique({ where: { id }, select: { ...detail, reportingManagerId: true } });
  if (!existing) throw notFound("Employee");

  const admin = can(session, "employees.edit");
  if (!admin && id !== session.employeeId) throw forbidden();

  const body = await readJson(req);
  const { reportingManagerId, joinDate, ...rest } = admin
    ? employeeUpdateSchema.parse(body)
    : { ...selfUpdateSchema.parse(body), reportingManagerId: undefined, joinDate: undefined };

  // Changing status is offboarding (or undoing it), not a profile edit: it needs the same right as
  // DELETE, and reactivating takes a seat on the plan like adding someone does.
  if (rest.status && rest.status !== existing.status) {
    await requirePermission("employees.deactivate");
    if (rest.status === "ACTIVE") await assertWithinEmployeeLimit(session.organizationId);
  }

  await assertRefsInOrg({ ...rest, reportingManagerId });
  if (reportingManagerId && reportingManagerId !== existing.reportingManagerId) {
    await assertNoReportingCycle(id, reportingManagerId);
  }
  if (rest.email && rest.email.toLowerCase() !== existing.email.toLowerCase()) {
    const taken = await db.employee.count({ where: { email: { equals: rest.email, mode: "insensitive" }, id: { not: id } } });
    if (taken) throw conflict("Another employee already uses this email", "EMAIL_TAKEN");
  }
  const employee = await db.employee.update({
    where: { id },
    data: {
      ...rest,
      ...(reportingManagerId !== undefined ? { reportingManagerId } : {}),
      ...(joinDate ? { joinDate: new Date(`${joinDate}T00:00:00Z`) } : {}),
    },
    select: detail,
  });
  await onEmployeeChanged(id, {
    managerChanged: reportingManagerId !== undefined && reportingManagerId !== existing.reportingManagerId,
    deactivated: existing.status === "ACTIVE" && employee.status === "INACTIVE",
  });
  const target = employeeTarget(employee);
  const statusChanged = existing.status !== employee.status;
  const verb = !statusChanged ? "Updated" : employee.status === "ACTIVE" ? "Reactivated" : "Deactivated";
  await logChanges(session, {
    action: !statusChanged ? "employees.updated" : employee.status === "ACTIVE" ? "employees.reactivated" : "employees.deactivated",
    target,
    summary: id === session.employeeId ? "Updated their own details" : `${verb} ${target.name}${statusChanged ? "" : "'s details"}`,
    changes: diffFields(LOGGED_FIELDS, loggedView(existing), loggedView(employee)),
  });
  return NextResponse.json(serialize(employee));
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requirePermission("employees.deactivate");
  const { id } = await params;
  const existing = await db.employee.findUnique({ where: { id } });
  if (!existing) throw notFound("Employee");
  const employee = await db.employee.update({ where: { id }, data: { status: "INACTIVE" }, select: detail });
  if (existing.status === "ACTIVE") {
    await onEmployeeChanged(id, { managerChanged: false, deactivated: true });
    const target = employeeTarget(employee);
    await logActivity(session, { action: "employees.deactivated", target, summary: `Deactivated ${target.name}` });
  }
  return NextResponse.json(serialize(employee));
});
