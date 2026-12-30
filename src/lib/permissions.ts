/**
 * Permission catalog for custom access roles.
 *
 * Modeled on the access-control split common to HRMS products (Zoho People, BambooHR,
 * Keka, Darwinbox): employee self-service is always on for every member, and roles
 * layer on top of it with "team" scope (people who report to you) and "organization"
 * scope (everyone) per module, plus admin-only configuration rights.
 *
 * Every key here is enforced by an API route; there are no decorative checkboxes.
 * Shared by server and client code, so keep it free of server-only imports.
 */

export type PermissionDef = { key: string; label: string; description: string };
export type PermissionGroup = { id: string; label: string; permissions: readonly PermissionDef[] };

export const PERMISSION_GROUPS = [
  {
    id: "employees",
    label: "Employees",
    permissions: [
      { key: "employees.view_all", label: "View the whole organization", description: "See everyone in the directory and the full Organization Chart. Without it (or another organization-wide permission) people see only themselves, their reporting manager and their direct reports." },
      { key: "employees.view_inactive", label: "View deactivated employees", description: "Include inactive people when browsing the directory." },
      { key: "employees.create", label: "Add employees", description: "Create new employee records." },
      { key: "employees.edit", label: "Edit employee profiles", description: "Change anyone's details, department, manager, location and photo." },
      { key: "employees.view_sensitive", label: "View sensitive employee details", description: "See anyone's identity numbers (PAN, Aadhaar, passport) and bank details." },
      { key: "employees.edit_sensitive", label: "Edit sensitive employee details", description: "Set anyone's identity numbers and bank details. Employees can see their own but cannot change them." },
      { key: "employees.deactivate", label: "Deactivate employees", description: "Mark an employee as inactive (offboarding)." },
    ],
  },
  {
    id: "leave",
    label: "Leave",
    permissions: [
      { key: "leave.approve_team", label: "Approve team leave", description: "See balances and approve or reject leave for direct reports." },
      { key: "leave.approve_all", label: "Approve leave for everyone", description: "See balances and decide leave requests across the organization." },
      { key: "leave.manage_types", label: "Manage leave types", description: "Create leave types and set their annual quotas." },
      { key: "leave.adjust_balances", label: "Adjust leave balances", description: "Credit or debit anyone's leave balance, with a reason kept in the adjustment history." },
      { key: "holidays.manage", label: "Manage holiday calendar", description: "Add and remove company holidays." },
    ],
  },
  {
    id: "attendance",
    label: "Attendance",
    permissions: [
      { key: "attendance.approve_team", label: "Manage team attendance", description: "View direct reports' attendance and decide their regularizations." },
      { key: "attendance.approve_all", label: "Manage everyone's attendance", description: "View anyone's attendance and decide any regularization." },
      { key: "attendance.remote_approve", label: "Approve remote work", description: "Review and decide remote work requests." },
      { key: "attendance.report_team", label: "Team attendance report", description: "Monthly report and CSV export for direct reports." },
      { key: "attendance.report_all", label: "Organization attendance report", description: "Monthly report and CSV export for all employees." },
      { key: "attendance.manage_locations", label: "Manage office locations", description: "Add or edit offices and their check-in geofence." },
      { key: "attendance.edit", label: "Edit attendance records", description: "Set or clear anyone's check-in/out for a day and import attendance from CSV; every change is kept in an audit trail." },
      { key: "attendance.manage_shifts", label: "Manage shifts", description: "Define work shifts (timings, grace, half/full-day hours) and the default shift." },
    ],
  },
  {
    id: "events",
    label: "Events",
    permissions: [
      { key: "events.post", label: "Post announcements", description: "Publish, edit and delete announcements, and add, rename or delete event tags." },
    ],
  },
  {
    id: "organization",
    label: "Organization",
    permissions: [
      { key: "org.structure", label: "Manage organization settings", description: "Organization settings, branding, time zone, weekly off, year cycle, and departments and designations." },
      { key: "org.members", label: "Manage members", description: "Add existing users to the organization and manage memberships." },
      { key: "org.email", label: "Configure email delivery", description: "Choose how notification emails are sent (Gmail, Resend or any SMTP service) and enter the sender's credentials." },
      { key: "org.mcp", label: "Connect AI assistants (MCP)", description: "See the MCP connection guide in Configure PeopleHub and connect Claude, ChatGPT, Cursor or another AI assistant to PeopleHub. The assistant can still only do what the person's other permissions allow." },
      { key: "policies.manage", label: "Manage company policies", description: "Publish and remove the company policies shown to everyone on the dashboard home." },
    ],
  },
] as const satisfies readonly PermissionGroup[];

export type Permission = (typeof PERMISSION_GROUPS)[number]["permissions"][number]["key"];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));

const LABELS = new Map<string, string>(PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => [p.key, p.label] as const)));
/** Display names, for the activity log. */
export const permissionLabels = (keys: readonly string[]): string[] => keys.map((k) => LABELS.get(k) ?? k);

const KNOWN = new Set<string>(ALL_PERMISSIONS);
export const isPermission = (k: string): k is Permission => KNOWN.has(k);

/** Drops keys that aren't in the catalog (e.g. a permission removed in a later release) and de-dupes. */
export const sanitizePermissions = (keys: readonly string[]): Permission[] => [...new Set(keys.filter(isPermission))];

/** Things every member can do regardless of role (employee self-service). Shown in the role editor for clarity. */
export const SELF_SERVICE = [
  "See their reporting manager and direct reports in the directory and Organization Chart (one level only)",
  "Edit their own phone number and photo",
  "Apply for and cancel their own leave",
  "Check in / out and request attendance regularization",
];

export type RolePreset = { id: string; label: string; description: string; permissions: Permission[] };

/** Starting points in the role editor; the admin can tick/untick from there. */
export const ROLE_PRESETS: RolePreset[] = [
  { id: "employee", label: "Employee", description: "Self-service only", permissions: [] },
  {
    id: "manager",
    label: "Manager",
    description: "Approves and reports on their direct reports",
    permissions: ["leave.approve_team", "attendance.approve_team", "attendance.report_team"],
  },
  {
    id: "hr",
    label: "HR",
    description: "Runs people operations across the organization",
    permissions: [
      "employees.view_all",
      "employees.view_inactive",
      "employees.create",
      "employees.edit",
      "employees.view_sensitive",
      "employees.edit_sensitive",
      "employees.deactivate",
      "leave.approve_team",
      "leave.approve_all",
      "leave.manage_types",
      "leave.adjust_balances",
      "holidays.manage",
      "attendance.approve_team",
      "attendance.approve_all",
      "attendance.remote_approve",
      "attendance.report_team",
      "attendance.report_all",
      "attendance.edit",
      "attendance.manage_shifts",
      "events.post",
      "org.structure",
    ],
  },
  { id: "all", label: "All permissions", description: "Everything except role management", permissions: ALL_PERMISSIONS },
];

const preset = (id: string) => ROLE_PRESETS.find((p) => p.id === id)!.permissions;

/** Built-in org roles whose default permissions an org admin can change on /roles. ADMIN is always everything. */
export const EDITABLE_BUILT_IN_ROLES = ["MANAGER", "EMPLOYEE"] as const;
export type EditableBuiltInRole = (typeof EDITABLE_BUILT_IN_ROLES)[number];

/**
 * An organization's own permissions for the built-in roles (`Organization.roleDefaults`).
 * A missing key means that role uses the factory default below.
 */
export type RoleDefaults = Partial<Record<EditableBuiltInRole, Permission[]>>;

/** Reads `Organization.roleDefaults` (JSON), dropping anything malformed or no longer in the catalog. */
export function parseRoleDefaults(json: unknown): RoleDefaults {
  const out: RoleDefaults = {};
  if (!json || typeof json !== "object" || Array.isArray(json)) return out;
  for (const role of EDITABLE_BUILT_IN_ROLES) {
    const v = (json as Record<string, unknown>)[role];
    if (Array.isArray(v)) out[role] = sanitizePermissions(v.filter((k): k is string => typeof k === "string"));
  }
  return out;
}

/** What a built-in role grants before an admin changes it. */
export function factoryDefaultPermissions(orgRole: "ADMIN" | "MANAGER" | "EMPLOYEE"): Permission[] {
  if (orgRole === "ADMIN") return ALL_PERMISSIONS;
  if (orgRole === "MANAGER") return preset("manager");
  return preset("employee");
}

/**
 * Permissions for someone with no custom role assigned, from their organization role: the
 * organization's own list for that role when it has set one, else the factory default.
 */
export function defaultPermissions(orgRole: "ADMIN" | "MANAGER" | "EMPLOYEE", overrides: RoleDefaults = {}): Permission[] {
  if (orgRole === "ADMIN") return ALL_PERMISSIONS;
  return overrides[orgRole] ?? factoryDefaultPermissions(orgRole);
}

/**
 * What anyone with active direct reports holds on top of their role, so picking someone as a
 * reporting manager is enough for them to approve and report on their team. Derived from
 * `Employee.reportingManagerId`, never stored: it goes away with their last active report.
 */
export const REPORTING_MANAGER_PERMISSIONS: readonly Permission[] = ["leave.approve_team", "attendance.approve_team", "attendance.report_team"];

/**
 * Effective permissions for a member: organization admins always hold everything (so an org
 * can never lock itself out); otherwise a custom access role's list, else their built-in
 * role's default (the organization's override, if any). `hasReports` adds the
 * REPORTING_MANAGER_PERMISSIONS, whichever role they have.
 */
export function effectivePermissions(
  orgRole: "ADMIN" | "MANAGER" | "EMPLOYEE",
  accessRolePermissions: readonly string[] | null | undefined,
  overrides: RoleDefaults = {},
  hasReports = false,
): Permission[] {
  if (orgRole === "ADMIN") return ALL_PERMISSIONS;
  const own = accessRolePermissions ? sanitizePermissions(accessRolePermissions) : defaultPermissions(orgRole, overrides);
  return hasReports ? [...new Set([...own, ...REPORTING_MANAGER_PERMISSIONS])] : own;
}
