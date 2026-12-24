import { NextResponse } from "next/server";
import { employeeTarget, logActivity } from "@/lib/activity";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requireSession, requirePermission, route, readJson, can, conflict } from "@/lib/authz";
import { assertRefsInOrg } from "@/lib/refs";
import { nextEmpCode } from "@/lib/org";
import { assertWithinEmployeeLimit } from "@/lib/subscription";
import { employeeCreateSchema, employeeListQuery, parseQuery } from "@/lib/validators";
import { toIsoDate } from "@/lib/dates";
import { canSee, visibilityFor, visibleManager, visibleWhere } from "@/lib/visibility";

function serialize<T extends { joinDate: Date }>(e: T) {
  return { ...e, joinDate: toIsoDate(e.joinDate) };
}

const summary = {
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
  reportingManagerId: true,
  accessRole: { select: { id: true, name: true } },
} satisfies Prisma.EmployeeSelect;

export const GET = route(async (req) => {
  const session = await requireSession();
  const q = parseQuery(employeeListQuery, req);
  const status = q.status === "ALL" ? undefined : can(session, "employees.view_inactive") ? q.status : "ACTIVE";

  // L1 visibility: without an org-wide permission only self, manager and direct reports.
  const visibility = await visibilityFor(session);
  const where: Prisma.EmployeeWhereInput = {
    ...(q.scope === "directory" ? {} : visibleWhere(visibility)),
    status,
    departmentId: q.departmentId,
    locationId: q.locationId,
    accessRoleId: q.accessRoleId,
    ...(q.q
      ? {
          OR: [
            { firstName: { contains: q.q, mode: "insensitive" } },
            { lastName: { contains: q.q, mode: "insensitive" } },
            { empCode: { contains: q.q, mode: "insensitive" } },
            { email: { contains: q.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, items] = await Promise.all([
    db.employee.count({ where }),
    db.employee.findMany({
      where,
      select: summary,
      orderBy: { firstName: "asc" },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);

  return NextResponse.json({
    items: items.map((e) =>
      serialize({
        ...e,
        // Directory scope lists people outside the viewer's L1 set: they get name, code, email, department, role, but not contact details or reporting line.
        phone: canSee(visibility, e.id) ? e.phone : null,
        // Whether the viewer may open the profile page (it 404s outside L1 visibility).
        viewable: canSee(visibility, e.id),
        reportingManagerId: visibleManager(visibility, e.reportingManagerId),
      }),
    ),
    total,
    page: q.page,
    pageSize: q.pageSize,
  });
});

export const POST = route(async (req) => {
  const session = await requirePermission("employees.create");
  const body = employeeCreateSchema.parse(await readJson(req));

  await assertRefsInOrg(body);
  // Same rule as PATCH; without it the (organizationId, email) unique index surfaced as a 500.
  if (await db.employee.count({ where: { email: { equals: body.email, mode: "insensitive" } } })) {
    throw conflict("Another employee already uses this email", "EMAIL_TAKEN");
  }

  await assertWithinEmployeeLimit(session.organizationId, 1);

  // A directory record with no login yet: the person is linked to it by verified email
  // when they join the organization (see provisionEmployee). Invite them from Organization -> Members.
  const employee = await db.employee.create({
    data: {
      empCode: await nextEmpCode(session.organizationId),
      firstName: body.firstName,
      lastName: body.lastName,
      email: body.email,
      phone: body.phone,
      joinDate: new Date(`${body.joinDate}T00:00:00Z`),
      departmentId: body.departmentId,
      designationId: body.designationId,
      locationId: body.locationId,
      reportingManagerId: body.reportingManagerId,
      shiftId: body.shiftId,
    },
    select: summary,
  });

  const target = employeeTarget(employee);
  await logActivity(session, { action: "employees.created", target, summary: `Added ${target.name} (${employee.empCode}) to the directory` });
  return NextResponse.json(serialize(employee), { status: 201 });
});
