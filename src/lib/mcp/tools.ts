import { z } from "zod";
import { db } from "@/lib/db";
import { isAdmin, requirePermission, requireSession } from "@/lib/authz";
import { PERMISSION_GROUPS, ROLE_PRESETS } from "@/lib/permissions";
import type { Session } from "@/lib/session";
import { currentCycleYear, employeeTimeZone } from "@/lib/timezone";
import { todayIso } from "@/lib/dates";
import { callRoute, describeError, type RouteCall, type RouteResult } from "./call-route";
import type { OrgChoice } from "./session";

import * as organizationRoute from "@/app/api/organization/route";
import * as membersRoute from "@/app/api/organization/members/route";
import * as lookupsRoute from "@/app/api/lookups/route";
import * as departmentsRoute from "@/app/api/departments/route";
import * as departmentRoute from "@/app/api/departments/[id]/route";
import * as designationsRoute from "@/app/api/designations/route";
import * as designationRoute from "@/app/api/designations/[id]/route";
import * as locationsRoute from "@/app/api/locations/route";
import * as locationRoute from "@/app/api/locations/[id]/route";
import * as shiftsRoute from "@/app/api/shifts/route";
import * as shiftRoute from "@/app/api/shifts/[id]/route";
import * as leaveTypesRoute from "@/app/api/leave/types/route";
import * as leaveTypeRoute from "@/app/api/leave/types/[id]/route";
import * as leaveBalancesRoute from "@/app/api/leave/balances/route";
import * as leaveAdjustmentsRoute from "@/app/api/leave/adjustments/route";
import * as holidaysRoute from "@/app/api/holidays/route";
import * as holidayRoute from "@/app/api/holidays/[id]/route";
import * as employeesRoute from "@/app/api/employees/route";
import * as employeeRoute from "@/app/api/employees/[id]/route";
import * as employeeRoleRoute from "@/app/api/employees/[id]/access-role/route";
import * as rolesRoute from "@/app/api/roles/route";
import * as roleRoute from "@/app/api/roles/[id]/route";
import * as roleDefaultsRoute from "@/app/api/roles/defaults/route";
import * as attendanceRoute from "@/app/api/attendance/route";
import * as checkInRoute from "@/app/api/attendance/check-in/route";
import * as checkOutRoute from "@/app/api/attendance/check-out/route";
import * as leaveRequestsRoute from "@/app/api/leave/requests/route";
import * as leavePreviewRoute from "@/app/api/leave/requests/preview/route";
import * as leaveCancelRoute from "@/app/api/leave/requests/[id]/cancel/route";

/**
 * The company-setup and employee self-service tools the MCP endpoint (src/app/api/mcp/route.ts) exposes. Every write goes
 * through the app's own route handler (see call-route.ts), so a tool can do exactly what the
 * caller could do in the web app and nothing more: permissions, validation and duplicate rules
 * are the API's.
 */

export type ToolContext = { session: Session; organization: OrgChoice; organizations: OrgChoice[] };

export type ToolAnnotations = { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };

export type McpTool = {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  annotations: ToolAnnotations;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
};

/** A failure the model should read and act on (shown as the tool result with isError). */
export class ToolError extends Error {}

function tool<S extends z.ZodObject>(def: {
  name: string;
  title: string;
  description: string;
  input: S;
  annotations?: ToolAnnotations;
  run: (args: z.infer<S>, ctx: ToolContext) => Promise<unknown>;
}): McpTool {
  return {
    ...def,
    annotations: def.annotations ?? {},
    // The MCP SDK has already validated against `input`; the cast only restores the static type.
    run: (args, ctx) => def.run(args as z.infer<S>, ctx),
  };
}

const unwrap = <T>(r: RouteResult<T>): T => {
  if (!r.ok) throw new ToolError(describeError(r.error));
  return r.data;
};

/** One route call per item, in order; a failed item doesn't stop the rest. */
async function batch<I>(items: I[], label: (item: I) => string, call: (item: I) => Promise<RouteResult | { skipped: string }>) {
  const created: unknown[] = [];
  const skipped: { item: string; reason: string }[] = [];
  const failed: { item: string; error: string }[] = [];
  for (const item of items) {
    try {
      const r = await call(item);
      if ("skipped" in r) skipped.push({ item: label(item), reason: r.skipped });
      else if (r.ok) created.push(r.data);
      else if (r.error.code === "DUPLICATE") skipped.push({ item: label(item), reason: r.error.message });
      else failed.push({ item: label(item), error: describeError(r.error) });
    } catch (e) {
      if (!(e instanceof ToolError)) throw e;
      failed.push({ item: label(item), error: e.message });
    }
  }
  return { created, skipped, failed, summary: `${created.length} created, ${skipped.length} skipped, ${failed.length} failed` };
}

// ---- Name-or-id references, so the model can say "Engineering" instead of looking up a cuid ----

type RefKind = "department" | "designation" | "location" | "shift";
const REF_TOOL: Record<RefKind, string> = {
  department: "add_departments",
  designation: "add_designations",
  location: "create_location",
  shift: "create_shift",
};

function refResolver() {
  const lists = new Map<RefKind, Promise<{ id: string; name: string }[]>>();
  const load = (kind: RefKind) => {
    if (!lists.has(kind)) {
      const select = { id: true, name: true } as const;
      lists.set(
        kind,
        kind === "department"
          ? db.department.findMany({ select })
          : kind === "designation"
            ? db.designation.findMany({ select })
            : kind === "location"
              ? db.location.findMany({ select })
              : db.shift.findMany({ select }),
      );
    }
    return lists.get(kind)!;
  };

  /** undefined = leave unchanged, null = clear, otherwise the id of the row with that id or name. */
  async function ref(kind: RefKind, value: string | null | undefined): Promise<string | null | undefined> {
    if (value === undefined || value === null) return value;
    const v = value.trim();
    if (!v) return null;
    const rows = await load(kind);
    const hit = rows.find((r) => r.id === v) ?? rows.find((r) => r.name.toLowerCase() === v.toLowerCase());
    if (hit) return hit.id;
    const names = rows.map((r) => r.name);
    throw new ToolError(
      `No ${kind} named "${v}". ${names.length ? `Existing: ${names.join(", ")}.` : `There are none yet.`} Create it with ${REF_TOOL[kind]} first, or use one of these.`,
    );
  }

  /** An employee by id, email or employee code. */
  async function employee(value: string | null | undefined): Promise<string | null | undefined> {
    if (value === undefined || value === null) return value;
    const v = value.trim();
    if (!v) return null;
    const hit = await db.employee.findFirst({
      where: {
        OR: [{ id: v }, { email: { equals: v, mode: "insensitive" } }, { empCode: { equals: v, mode: "insensitive" } }],
      },
      select: { id: true },
    });
    if (!hit) throw new ToolError(`No employee with id, email or employee code "${v}".`);
    return hit.id;
  }

  /** A leave type by id, code or name (case-insensitive). */
  async function leaveType(value: string): Promise<string> {
    const v = value.trim();
    const types = await db.leaveType.findMany({ select: { id: true, name: true, code: true } });
    const hit =
      types.find((t) => t.id === v) ??
      types.find((t) => t.code.toLowerCase() === v.toLowerCase()) ??
      types.find((t) => t.name.toLowerCase() === v.toLowerCase());
    if (hit) return hit.id;
    const known = types.map((t) => `${t.name} (${t.code})`);
    throw new ToolError(`No leave type named "${v}". ${known.length ? `Existing: ${known.join(", ")}.` : "There are none yet: create one with create_leave_type."}`);
  }

  return { ref, employee, leaveType };
}

// ---- Shared field schemas (plain types: the route handlers do the real validation) ----

const isoDate = z.string().describe("YYYY-MM-DD");
const hhmm = z.string().describe("24-hour HH:mm, e.g. 09:30");
const id = z.string().min(1);
const nameOrId = (what: string) => z.string().describe(`${what} name (case-insensitive) or id`);
const weekOff = z
  .string()
  .describe('Weekly offs as weekday numbers, 0 = Sunday ... 6 = Saturday. "0,6" = every Sat & Sun; "0,6#2,6#4" = Sundays plus the 2nd and 4th Saturday.');
const timeZone = z.string().describe("IANA time zone, e.g. Asia/Kolkata, Europe/London");

const employeeFields = {
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().describe("Work email. They are linked to this record when they sign in to PeopleHub with it."),
  phone: z.string().optional().describe("Any format; numbers without a country code are treated as +91"),
  joinDate: isoDate,
  department: nameOrId("Department").optional(),
  designation: nameOrId("Designation").optional(),
  location: nameOrId("Location").optional(),
  shift: nameOrId("Shift").optional().describe("Shift name or id; omit for the organization's default shift"),
  reportingManager: z.string().optional().describe("The manager's email, employee code or id. They must already exist (earlier in the same list is fine)."),
};

// ---- Tools ----

const getCompanySetup = tool({
  name: "get_company_setup",
  title: "Get company setup",
  description:
    "Start here. Returns the organization's current setup (settings incl. its year cycle, departments, designations, locations, shifts, leave types, this year's holidays, roles, employee count) with ids, who you are and what you may change, and a checklist of what is still missing. " +
    "Leave and holiday `year` values everywhere are cycle years: the year the organization's cycle starts in (yearCycle), e.g. with an April start 2026 = 1 Apr 2026 - 31 Mar 2027.",
  input: z.object({}),
  annotations: { readOnlyHint: true },
  run: async (_args, { session, organization, organizations }) => {
    const get = <T>(handler: Parameters<typeof callRoute>[0], call: RouteCall) => callRoute<T>(handler, call).then(unwrap);
    const [settings, refs, locations, leaveTypes, holidays, employees] = await Promise.all([
      get<{ name: string; timeZone: string; weekOff: string; yearStartMonth: number }>(organizationRoute.GET, { path: "/api/organization" }),
      get<{
        departments: { id: string; name: string }[];
        designations: { id: string; name: string }[];
        locations: { id: string; name: string }[];
        shifts: { id: string; name: string; startTime: string; endTime: string; isDefault: boolean }[];
      }>(lookupsRoute.GET, { path: "/api/lookups" }),
      get<{ items: unknown[] }>(locationsRoute.GET, { path: "/api/locations" }),
      get<{ items: { id: string; name: string; code: string; annualQuota: unknown; paid: boolean; active: boolean }[] }>(leaveTypesRoute.GET, {
        path: "/api/leave/types",
      }),
      // No year: the route defaults to the current cycle and says which one it is.
      get<{
        year: number;
        cycle: { startMonth: number; label: string; from: string; to: string };
        items: { id: string; date: string; name: string; location: { name: string } | null }[];
      }>(holidaysRoute.GET, { path: "/api/holidays" }),
      get<{ total: number }>(employeesRoute.GET, { path: "/api/employees", query: { pageSize: 1 } }),
    ]);
    const roleList = isAdmin(session)
      ? await get<{
          items: { id: string; name: string; permissions: string[] }[];
          builtIn: { key: string; name: string; permissions: string[]; editable: boolean; customized: boolean }[];
        }>(rolesRoute.GET, { path: "/api/roles" })
      : undefined;
    const roles = roleList?.items.map((r) => ({ id: r.id, name: r.name, permissions: r.permissions }));
    // What each org role grants people with no custom role; MANAGER and EMPLOYEE are editable with update_built_in_role.
    const builtInRoles = roleList?.builtIn.map((b) => ({ orgRole: b.key, name: b.name, permissions: b.permissions, editable: b.editable, customized: b.customized }));

    const can = (p: string) => (session.permissions as string[]).includes(p);
    const missing: string[] = [];
    if (!refs.locations.length) missing.push("No office locations: add one with create_location (with coordinates to geofence check-ins).");
    if (!refs.shifts.length) missing.push("No shifts: create the usual working hours with create_shift (isDefault: true).");
    else if (!refs.shifts.some((s) => s.isDefault)) missing.push("No default shift: mark one with update_shift { isDefault: true }.");
    if (!refs.departments.length) missing.push("No departments: add_departments.");
    if (!refs.designations.length) missing.push("No designations (job titles): add_designations.");
    if (!holidays.items.length) missing.push(`No holidays for ${holidays.cycle.label} (${holidays.cycle.from} to ${holidays.cycle.to}): add_holidays.`);
    if (employees.total <= 1) missing.push("Only you are in the directory: add_employees.");

    return {
      you: {
        name: session.name,
        role: session.role,
        accessRole: session.accessRole?.name ?? null,
        canChange: {
          organizationSettingsDepartmentsDesignations: can("org.structure"),
          locations: can("attendance.manage_locations"),
          shifts: can("attendance.manage_shifts"),
          leaveTypes: can("leave.manage_types"),
          leaveBalances: can("leave.adjust_balances"),
          holidays: can("holidays.manage"),
          addEmployees: can("employees.create"),
          editEmployees: can("employees.edit"),
          addMembers: can("org.members"),
          roles: isAdmin(session),
        },
      },
      organization: { ...organization, settings },
      // The year cycle leave balances and holiday lists follow; `year` arguments of other tools are this kind of year.
      yearCycle: { startMonth: holidays.cycle.startMonth, currentYear: holidays.year, label: holidays.cycle.label, from: holidays.cycle.from, to: holidays.cycle.to },
      otherOrganizations: organizations.filter((o) => o.id !== organization.id).map((o) => o.name),
      departments: refs.departments,
      designations: refs.designations,
      locations: locations.items,
      shifts: refs.shifts,
      leaveTypes: leaveTypes.items,
      holidays: { year: holidays.year, label: holidays.cycle.label, items: holidays.items.map((h) => ({ id: h.id, date: h.date, name: h.name, location: h.location?.name ?? "All locations" })) },
      employeeCount: employees.total,
      ...(roles ? { roles } : {}),
      ...(builtInRoles ? { builtInRoles } : {}),
      stillToDo: missing,
    };
  },
});

const listEmployees = tool({
  name: "list_employees",
  title: "List employees",
  description: "Search the employee directory (name, email or employee code). Returns ids, department, designation, location and manager id.",
  input: z.object({
    search: z.string().optional(),
    department: nameOrId("Department").optional(),
    status: z.enum(["ACTIVE", "INACTIVE", "ALL"]).optional(),
    page: z.number().int().min(1).optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
  }),
  annotations: { readOnlyHint: true },
  run: async (a) => {
    const departmentId = await refResolver().ref("department", a.department);
    return unwrap(
      await callRoute(employeesRoute.GET, {
        path: "/api/employees",
        query: { q: a.search, departmentId, status: a.status, page: a.page, pageSize: a.pageSize ?? 50 },
      }),
    );
  },
});

const listHolidays = tool({
  name: "list_holidays",
  title: "List holidays",
  description: "Holidays in one year of the organization's year cycle (default: the current one), with ids. The result says which dates the year covers.",
  input: z.object({ year: z.number().int().min(2000).max(2100).optional().describe("Cycle year: the year the cycle starts in (see yearCycle in get_company_setup)") }),
  annotations: { readOnlyHint: true },
  run: async ({ year }) => unwrap(await callRoute(holidaysRoute.GET, { path: "/api/holidays", query: { year } })),
});

const listPermissions = tool({
  name: "list_permissions",
  title: "List permissions",
  description: "Every permission key that can be put in a custom access role, grouped, plus the built-in role presets (e.g. HR, Team lead) to start from.",
  input: z.object({}),
  annotations: { readOnlyHint: true },
  run: async () => ({
    groups: PERMISSION_GROUPS.map((g) => ({ group: g.label, permissions: g.permissions.map((p) => ({ key: p.key, label: p.label, description: p.description })) })),
    presets: ROLE_PRESETS.map((p) => ({ name: p.label, description: p.description, permissions: p.permissions })),
  }),
});

const updateOrganizationSettings = tool({
  name: "update_organization_settings",
  title: "Update organization settings",
  description:
    "Set the organization's time zone and/or weekly-off pattern (locations can override both), whether employees may show their Google Calendar on the home screen (calendarEnabled), " +
    "and/or its year cycle (yearStartMonth: 1 = January-December, 4 = April-March). Changing the year cycle moves every leave balance onto the new cycle and recalculates joining-year grants: confirm with the user first.",
  input: z.object({
    timeZone: timeZone.optional(),
    weekOff: weekOff.optional(),
    calendarEnabled: z.boolean().optional(),
    yearStartMonth: z.number().int().min(1).max(12).optional().describe("First month of the company's year: 1 = January-December, 4 = April-March"),
  }),
  annotations: { idempotentHint: true },
  run: async (body) => unwrap(await callRoute(organizationRoute.PATCH, { method: "PATCH", path: "/api/organization", body })),
});

const addDepartments = tool({
  name: "add_departments",
  title: "Add departments",
  description: "Create one or more departments. Names that already exist are skipped, so it is safe to re-run.",
  input: z.object({ names: z.array(z.string()).min(1).max(100) }),
  annotations: { idempotentHint: true },
  run: ({ names }) => batch(names, (n) => n, (name) => callRoute(departmentsRoute.POST, { path: "/api/departments", body: { name } })),
});

const deleteDepartment = tool({
  name: "delete_department",
  title: "Delete department",
  description: "Delete a department by id. Refused while employees are still in it. Confirm with the user first.",
  input: z.object({ id }),
  annotations: { destructiveHint: true, idempotentHint: true },
  run: async ({ id }) => unwrap(await callRoute(departmentRoute.DELETE, { method: "DELETE", path: `/api/departments/${id}`, params: { id } })),
});

const addDesignations = tool({
  name: "add_designations",
  title: "Add designations",
  description: "Create one or more designations (job titles, e.g. Software Engineer, HR Manager). Existing names are skipped.",
  input: z.object({ names: z.array(z.string()).min(1).max(100) }),
  annotations: { idempotentHint: true },
  run: ({ names }) => batch(names, (n) => n, (name) => callRoute(designationsRoute.POST, { path: "/api/designations", body: { name } })),
});

const deleteDesignation = tool({
  name: "delete_designation",
  title: "Delete designation",
  description: "Delete a designation by id. Refused while employees still hold it. Confirm with the user first.",
  input: z.object({ id }),
  annotations: { destructiveHint: true, idempotentHint: true },
  run: async ({ id }) => unwrap(await callRoute(designationRoute.DELETE, { method: "DELETE", path: `/api/designations/${id}`, params: { id } })),
});

const locationFields = {
  name: z.string(),
  timeZone: timeZone.nullable().optional().describe("IANA zone for people based here; null/omitted = the organization's"),
  weekOff: weekOff.nullable().optional().describe("Weekly-off pattern for this location; null/omitted = the organization's"),
  latitude: z.number().nullable().optional().describe("Office coordinates for geofenced check-in; omit both for a non-office location such as Remote"),
  longitude: z.number().nullable().optional(),
  radiusMeters: z.number().int().optional().describe("Geofence radius, 20-5000 m (default 200)"),
};

const createLocation = tool({
  name: "create_location",
  title: "Create location",
  description: "Create an office or work location.",
  input: z.object(locationFields),
  run: async (body) => unwrap(await callRoute(locationsRoute.POST, { path: "/api/locations", body })),
});

const updateLocation = tool({
  name: "update_location",
  title: "Update location",
  description: "Change a location's name, time zone, week-off pattern or geofence. Send only the fields to change.",
  input: z.object({ id, ...locationFields, name: z.string().optional() }),
  annotations: { idempotentHint: true },
  run: async ({ id, ...body }) => unwrap(await callRoute(locationRoute.PATCH, { method: "PATCH", path: `/api/locations/${id}`, body, params: { id } })),
});

const shiftFields = {
  name: z.string(),
  startTime: hhmm,
  endTime: hhmm.describe("24-hour HH:mm; earlier than startTime means it ends the next day"),
  graceMinutes: z.number().int().optional().describe("Minutes after start still counted on time (default 15)"),
  halfDayMinutes: z.number().int().optional().describe("Worked minutes for a half day (default 240)"),
  fullDayMinutes: z.number().int().optional().describe("Worked minutes for a full day (default 480)"),
  isDefault: z.boolean().optional().describe("The shift for everyone without one assigned"),
};

const createShift = tool({
  name: "create_shift",
  title: "Create shift",
  description: "Create a working-hours shift.",
  input: z.object(shiftFields),
  run: async (body) => unwrap(await callRoute(shiftsRoute.POST, { path: "/api/shifts", body })),
});

const updateShift = tool({
  name: "update_shift",
  title: "Update shift",
  description: "Change a shift. Send only the fields to change.",
  input: z.object({ id, ...shiftFields, name: z.string().optional(), startTime: hhmm.optional(), endTime: hhmm.optional() }),
  annotations: { idempotentHint: true },
  run: async ({ id, ...body }) => unwrap(await callRoute(shiftRoute.PATCH, { method: "PATCH", path: `/api/shifts/${id}`, body, params: { id } })),
});

const deleteShift = tool({
  name: "delete_shift",
  title: "Delete shift",
  description: "Delete a shift by id. Confirm with the user first.",
  input: z.object({ id }),
  annotations: { destructiveHint: true, idempotentHint: true },
  run: async ({ id }) => unwrap(await callRoute(shiftRoute.DELETE, { method: "DELETE", path: `/api/shifts/${id}`, params: { id } })),
});

const leaveTypeFields = {
  name: z.string(),
  code: z.string().describe("Short code, up to 10 characters, e.g. CL"),
  annualQuota: z.number().describe("Days per year"),
  paid: z.boolean().optional(),
  carryForward: z.boolean().optional().describe("Unused days roll into next year"),
  maxCarryForward: z.number().nullable().optional().describe("Cap on carried days; null = no cap"),
  allowHalfDay: z.boolean().optional(),
};

const createLeaveType = tool({
  name: "create_leave_type",
  title: "Create leave type",
  description: "Create a leave type. New organizations already have Casual (CL), Sick (SL), Earned (EL) and Loss of Pay (LOP): check get_company_setup first.",
  input: z.object(leaveTypeFields),
  run: async (body) => unwrap(await callRoute(leaveTypesRoute.POST, { path: "/api/leave/types", body })),
});

const updateLeaveType = tool({
  name: "update_leave_type",
  title: "Update leave type",
  description: "Change a leave type (e.g. its annual quota). Send only the fields to change; changing the quota updates this year's balances.",
  input: z.object({ id, ...leaveTypeFields, name: z.string().optional(), code: z.string().optional(), annualQuota: z.number().optional() }),
  annotations: { idempotentHint: true },
  run: async ({ id, ...body }) => unwrap(await callRoute(leaveTypeRoute.PATCH, { method: "PATCH", path: `/api/leave/types/${id}`, body, params: { id } })),
});

const employeeArg = z.string().describe("The employee's email, employee code or id");
const yearArg = z
  .number()
  .int()
  .min(2000)
  .max(2100)
  .optional()
  .describe("Cycle year: the year the organization's year cycle starts in (yearCycle in get_company_setup; with an April start, 2026 = Apr 2026 - Mar 2027). Default: the current one");

type Balance = { leaveTypeId: string; code: string; name: string; granted: number; used: number; pending: number; available: number };

const getLeaveBalances = tool({
  name: "get_leave_balances",
  title: "Get leave balances",
  description:
    "Leave balances for a year, per leave type: granted (annual grant + carried forward), used, pending and available days. " +
    "Omit employee for your own; someone else's needs leave approval rights over them.",
  input: z.object({ employee: employeeArg.optional().describe("The employee's email, employee code or id; omit for yourself"), year: yearArg }),
  annotations: { readOnlyHint: true },
  run: async ({ employee, year }, { session }) => {
    const employeeId = employee ? (await refResolver().employee(employee))! : session.employeeId;
    return unwrap(await callRoute(leaveBalancesRoute.GET, { path: "/api/leave/balances", query: { employeeId, year } }));
  },
});

const adjustLeaveBalance = tool({
  name: "adjust_leave_balance",
  title: "Adjust leave balance",
  description:
    "Credit (positive days) or debit (negative days) an employee's leave balance for one leave type and year, in half-day steps, with a reason. " +
    "It is recorded in their adjustment history and the employee is notified. Not idempotent: each call adds another adjustment, so don't retry a call that succeeded. " +
    "You can't adjust your own balance, and the grant can't go below zero. Confirm the employee, type and number of days with the user first.",
  input: z.object({
    employee: employeeArg,
    leaveType: z.string().describe("Leave type code (e.g. CL), name or id"),
    days: z.number().describe("Signed days in half-day steps: 2 credits two days, -1.5 debits one and a half"),
    reason: z.string().describe("Why, shown to the employee (3-500 characters)"),
    year: yearArg,
  }),
  run: async ({ employee, leaveType, days, reason, year }) => {
    const refs = refResolver();
    const employeeId = (await refs.employee(employee))!;
    const leaveTypeId = await refs.leaveType(leaveType);
    const body = { employeeId, leaveTypeId, year: year ?? (await currentCycleYear()), days, reason };
    const adjustment = unwrap(await callRoute(leaveAdjustmentsRoute.POST, { path: "/api/leave/adjustments", body }));
    const balances = await callRoute<{ balances: Balance[] }>(leaveBalancesRoute.GET, { path: "/api/leave/balances", query: { employeeId, year: body.year } });
    return { adjustment, balance: balances.ok ? (balances.data.balances.find((b) => b.leaveTypeId === leaveTypeId) ?? null) : null };
  },
});

const addHolidays = tool({
  name: "add_holidays",
  title: "Add holidays",
  description: "Add one or more holidays. A holiday with the same date, name and location as an existing one is skipped.",
  input: z.object({
    holidays: z
      .array(z.object({ date: isoDate, name: z.string(), location: nameOrId("Location").optional().describe("Only for one location; omit for all") }))
      .min(1)
      .max(100),
  }),
  annotations: { idempotentHint: true },
  run: async ({ holidays }) => {
    const refs = refResolver();
    return batch(
      holidays,
      (h) => `${h.date} ${h.name}`,
      async (h) => {
        const locationId = (await refs.ref("location", h.location)) ?? null;
        const date = new Date(`${h.date}T00:00:00Z`);
        if (!Number.isNaN(date.getTime())) {
          const exists = await db.holiday.count({ where: { date, locationId, name: { equals: h.name.trim(), mode: "insensitive" } } });
          if (exists) return { skipped: "Already exists" };
        }
        return callRoute(holidaysRoute.POST, { path: "/api/holidays", body: { date: h.date, name: h.name, locationId } });
      },
    );
  },
});

const deleteHoliday = tool({
  name: "delete_holiday",
  title: "Delete holiday",
  description: "Delete a holiday by id. Confirm with the user first.",
  input: z.object({ id }),
  annotations: { destructiveHint: true, idempotentHint: true },
  run: async ({ id }) => unwrap(await callRoute(holidayRoute.DELETE, { method: "DELETE", path: `/api/holidays/${id}`, params: { id } })),
});

const addEmployees = tool({
  name: "add_employees",
  title: "Add employees",
  description:
    "Add people to the directory, in order (list managers before their reports). Departments, designations, locations and shifts are matched by name and must exist already. " +
    "An email already in the directory is skipped. This sends no email: each person gets access when they are added as a member (add_organization_member) or join, and sign in with this email.",
  input: z.object({ employees: z.array(z.object(employeeFields)).min(1).max(200) }),
  run: async ({ employees }) => {
    await requirePermission("employees.create");
    const refs = refResolver();
    return batch(
      employees,
      (e) => e.email,
      async (e) => {
        if (await db.employee.count({ where: { email: { equals: e.email.trim(), mode: "insensitive" } } })) return { skipped: "Email already in the directory" };
        return callRoute(employeesRoute.POST, {
          path: "/api/employees",
          body: {
            firstName: e.firstName,
            lastName: e.lastName,
            email: e.email.trim(),
            phone: e.phone,
            joinDate: e.joinDate,
            departmentId: await refs.ref("department", e.department),
            designationId: await refs.ref("designation", e.designation),
            locationId: await refs.ref("location", e.location),
            shiftId: await refs.ref("shift", e.shift),
            reportingManagerId: await refs.employee(e.reportingManager),
          },
        });
      },
    );
  },
});

const nullableRef = (what: string) => nameOrId(what).nullable().optional().describe(`${what} name or id; null to clear`);

const updateEmployee = tool({
  name: "update_employee",
  title: "Update employee",
  description:
    "Change an employee's details, department, designation, location, shift, reporting manager or status (INACTIVE deactivates, ACTIVE reactivates; either needs the deactivate-employees permission and reactivating counts against the plan's employee limit). Send only the fields to change.",
  input: z.object({
    employee: z.string().describe("The employee's email, employee code or id"),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().nullable().optional(),
    joinDate: isoDate.optional(),
    department: nullableRef("Department"),
    designation: nullableRef("Designation"),
    location: nullableRef("Location"),
    shift: nullableRef("Shift"),
    reportingManager: z.string().nullable().optional().describe("Manager's email, employee code or id; null to clear"),
    status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  }),
  annotations: { idempotentHint: true },
  run: async ({ employee, department, designation, location, shift, reportingManager, ...rest }) => {
    await requirePermission("employees.edit");
    const refs = refResolver();
    const id = (await refs.employee(employee))!;
    const body = {
      ...rest,
      departmentId: await refs.ref("department", department),
      designationId: await refs.ref("designation", designation),
      locationId: await refs.ref("location", location),
      shiftId: await refs.ref("shift", shift),
      reportingManagerId: await refs.employee(reportingManager),
    };
    return unwrap(await callRoute(employeeRoute.PATCH, { method: "PATCH", path: `/api/employees/${id}`, body, params: { id } }));
  },
});

const addOrganizationMember = tool({
  name: "add_organization_member",
  title: "Add organization member",
  description:
    "Give an existing PeopleHub account access to this organization, with org role EMPLOYEE (default), MANAGER or ADMIN. The person must have signed up already; no email is sent. " +
    "Their directory record (add_employees, same email) is linked on their first sign-in.",
  input: z.object({ email: z.string(), role: z.enum(["ADMIN", "MANAGER", "EMPLOYEE"]).optional() }),
  run: async (body) => {
    unwrap(await callRoute(membersRoute.POST, { path: "/api/organization/members", body }));
    return { ok: true, email: body.email, role: body.role ?? "EMPLOYEE" };
  },
});

const roleFields = {
  name: z.string(),
  description: z.string().nullable().optional(),
  permissions: z.array(z.string()).describe("Permission keys from list_permissions"),
};

const createAccessRole = tool({
  name: "create_access_role",
  title: "Create access role",
  description: "Create a custom access role (e.g. HR, Team lead) from permission keys (see list_permissions). Organization admins only.",
  input: z.object(roleFields),
  run: async (body) => unwrap(await callRoute(rolesRoute.POST, { path: "/api/roles", body })),
});

const updateAccessRole = tool({
  name: "update_access_role",
  title: "Update access role",
  description: "Rename a custom access role or replace its permission list. Organization admins only.",
  input: z.object({ id, name: z.string().optional(), description: z.string().nullable().optional(), permissions: roleFields.permissions.optional() }),
  annotations: { idempotentHint: true },
  run: async ({ id, ...body }) => unwrap(await callRoute(roleRoute.PATCH, { method: "PATCH", path: `/api/roles/${id}`, body, params: { id } })),
});

const updateBuiltInRole = tool({
  name: "update_built_in_role",
  title: "Update built-in role",
  description:
    "Change what the built-in MANAGER or EMPLOYEE org role grants everyone who holds it and has no custom access role, from permission keys (see list_permissions); permissions null restores PeopleHub's default. ADMIN always has every permission and can't be changed. Organization admins only.",
  input: z.object({
    role: z.enum(["MANAGER", "EMPLOYEE"]),
    permissions: roleFields.permissions.nullable(),
  }),
  annotations: { idempotentHint: true },
  run: async (body) => unwrap(await callRoute(roleDefaultsRoute.PUT, { method: "PUT", path: "/api/roles/defaults", body })),
});

const assignAccessRole = tool({
  name: "assign_access_role",
  title: "Assign access role",
  description: "Give an employee a custom access role, or null to return them to their org role's defaults. Organization admins only.",
  input: z.object({
    employee: z.string().describe("The employee's email, employee code or id"),
    role: z.string().nullable().describe("Access role name or id, or null"),
  }),
  annotations: { idempotentHint: true },
  run: async ({ employee, role }) => {
    await requireSession("ADMIN");
    const id = (await refResolver().employee(employee))!;
    let accessRoleId: string | null = null;
    if (role) {
      const hit = await db.accessRole.findFirst({ where: { OR: [{ id: role }, { name: { equals: role.trim(), mode: "insensitive" } }] }, select: { id: true } });
      if (!hit) throw new ToolError(`No access role named "${role}". Create it with create_access_role first.`);
      accessRoleId = hit.id;
    }
    return unwrap(await callRoute(employeeRoleRoute.PUT, { method: "PUT", path: `/api/employees/${id}/access-role`, body: { accessRoleId }, params: { id } }));
  },
});

// ---- Employee self-service: the caller's own attendance and leave ----
// These need no setup permission, only what every member can do in the web app (permissions.ts SELF_SERVICE).

const REMOTE_PUNCH_NOTE =
  "An assistant sends no GPS location, so this is recorded as a remote (not in-office) session; checking out of it raises a remote-work request for HR to review. " +
  "For a geofenced office check-in, use the PeopleHub app.";

const getMyAttendance = tool({
  name: "get_my_attendance",
  title: "Get my attendance",
  description:
    "Your own attendance for a month, day by day (status, check-in/out, worked minutes, sessions, open session), with a summary. " +
    "Without a month it is the current one, and `today` is today's entry: use it to see whether you are checked in (openSince is set) before check_in or check_out.",
  input: z.object({ month: z.string().optional().describe("YYYY-MM; default the current month") }),
  annotations: { readOnlyHint: true },
  run: async ({ month }, { session }) => {
    const today = todayIso(new Date(), await employeeTimeZone(session.employeeId));
    const data = unwrap(
      await callRoute<{ days: { date: string }[] }>(attendanceRoute.GET, { path: "/api/attendance", query: { month: month ?? today.slice(0, 7) } }),
    );
    return { ...data, today: data.days.find((d) => d.date === today) ?? null };
  },
});

const checkIn = tool({
  name: "check_in",
  title: "Check in",
  description: `Check yourself in now, starting a work session. Fails if you are already checked in. ${REMOTE_PUNCH_NOTE}`,
  input: z.object({}),
  run: async () => ({ ...unwrap(await callRoute<object>(checkInRoute.POST, { method: "POST", path: "/api/attendance/check-in" })), note: REMOTE_PUNCH_NOTE }),
});

const checkOut = tool({
  name: "check_out",
  title: "Check out",
  description:
    "Check yourself out now, ending your open work session (also one still open from an overnight shift that began yesterday). Fails if you aren't checked in. " +
    "A session ended here counts as remote work and goes to HR as a remote-work request.",
  input: z.object({}),
  run: async () => unwrap(await callRoute(checkOutRoute.POST, { method: "POST", path: "/api/attendance/check-out" })),
});

const dayPart = z
  .enum(["FULL", "FIRST_HALF", "SECOND_HALF"])
  .optional()
  .describe("FULL (default) or a half day; a half day needs fromDate = toDate and a leave type that allows half days");

const previewLeave = tool({
  name: "preview_leave",
  title: "Preview leave",
  description:
    "Before applying: how many working days a leave from fromDate to toDate takes for you (weekly offs and holidays don't count), whether the leave type's balance covers it, " +
    "and, when it doesn't, a suggested split across your other leave types (pass it to apply_leave as parts). Nothing is submitted.",
  input: z.object({ leaveType: z.string().describe("Leave type code (e.g. CL), name or id"), fromDate: isoDate, toDate: isoDate, dayPart }),
  annotations: { readOnlyHint: true },
  run: async ({ leaveType, fromDate, toDate, dayPart }) => {
    const leaveTypeId = await refResolver().leaveType(leaveType);
    return unwrap(await callRoute(leavePreviewRoute.GET, { path: "/api/leave/requests/preview", query: { leaveTypeId, fromDate, toDate, dayPart: dayPart ?? "FULL" } }));
  },
});

const applyLeave = tool({
  name: "apply_leave",
  title: "Apply for leave",
  description:
    "Apply for leave for yourself; it goes to your approver as PENDING and they are notified. Give leaveType for one type, or parts to split one date range across several types in order " +
    "(combined leave, full days only, e.g. 3 days CL then 2 days EL). Refused if the balance doesn't cover it, the dates overlap leave you already have, or the range crosses the organization's year cycle. " +
    "Read the type, dates, day part and reason back to the user and get their confirmation before calling; preview_leave shows the day count and balance first.",
  input: z.object({
    leaveType: z.string().optional().describe("Leave type code (e.g. CL), name or id. Not with parts."),
    fromDate: isoDate,
    toDate: isoDate,
    dayPart,
    reason: z.string().describe("Why, shown to your approver (3-500 characters)"),
    parts: z
      .array(z.object({ leaveType: z.string().describe("Leave type code, name or id"), days: z.number().int().min(1) }))
      .optional()
      .describe("Combined leave: 2-5 types whose days add up to the working days in the range. Not with leaveType or a half day."),
  }),
  run: async ({ leaveType, fromDate, toDate, dayPart, reason, parts }) => {
    const refs = refResolver();
    if (parts?.length) {
      if (leaveType) throw new ToolError("Give either leaveType or parts, not both.");
      const body = { fromDate, toDate, reason, parts: await Promise.all(parts.map(async (p) => ({ leaveTypeId: await refs.leaveType(p.leaveType), days: p.days }))) };
      return unwrap(await callRoute(leaveRequestsRoute.POST, { path: "/api/leave/requests", body }));
    }
    if (!leaveType) throw new ToolError("Give leaveType (or parts for a combined leave).");
    const body = { leaveTypeId: await refs.leaveType(leaveType), fromDate, toDate, dayPart: dayPart ?? "FULL", reason };
    return unwrap(await callRoute(leaveRequestsRoute.POST, { path: "/api/leave/requests", body }));
  },
});

const listMyLeaveRequests = tool({
  name: "list_my_leave_requests",
  title: "List my leave requests",
  description: "Your own leave requests, newest first, with ids, dates, days, status and approver. Use it to find the id for withdraw_leave.",
  input: z.object({
    status: z.enum(["PENDING", "APPROVED", "REJECTED", "CANCELLED"]).optional(),
    year: yearArg.describe("Cycle year (see yearCycle in get_company_setup); omit for all years"),
  }),
  annotations: { readOnlyHint: true },
  run: async ({ status, year }) => unwrap(await callRoute(leaveRequestsRoute.GET, { path: "/api/leave/requests", query: { scope: "mine", status, year } })),
});

const withdrawLeave = tool({
  name: "withdraw_leave",
  title: "Withdraw leave",
  description:
    "Withdraw (cancel) one of your own leave requests by id: a pending one, or an approved one that hasn't started yet (its days go back to your balance). " +
    "A combined leave is withdrawn as a whole. Leave that has already started can't be withdrawn here; return early from the PeopleHub app instead. Confirm with the user first.",
  input: z.object({ id: id.describe("Leave request id from list_my_leave_requests") }),
  annotations: { destructiveHint: true, idempotentHint: true },
  run: async ({ id }) => unwrap(await callRoute(leaveCancelRoute.POST, { method: "POST", path: `/api/leave/requests/${id}/cancel`, params: { id } })),
});

export const MCP_TOOLS: McpTool[] = [
  getCompanySetup,
  listEmployees,
  listHolidays,
  listPermissions,
  updateOrganizationSettings,
  addDepartments,
  deleteDepartment,
  addDesignations,
  deleteDesignation,
  createLocation,
  updateLocation,
  createShift,
  updateShift,
  deleteShift,
  createLeaveType,
  updateLeaveType,
  getLeaveBalances,
  adjustLeaveBalance,
  addHolidays,
  deleteHoliday,
  addEmployees,
  updateEmployee,
  addOrganizationMember,
  createAccessRole,
  updateAccessRole,
  updateBuiltInRole,
  assignAccessRole,
  getMyAttendance,
  checkIn,
  checkOut,
  previewLeave,
  applyLeave,
  listMyLeaveRequests,
  withdrawLeave,
];
