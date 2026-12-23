/**
 * Plan catalog shared by the server and the platform console.
 *
 * A plan grants a set of product modules and an active-employee cap. The keys below are the
 * single source of truth: the platform UI renders them, the API gate in src/lib/authz.ts
 * enforces them per route, and the org pages/nav hide what the plan doesn't include.
 *
 * Keep this file free of server-only imports (it ships to the client).
 */

export type PlanModuleDef = { key: string; label: string; description: string };

export const PLAN_MODULES = [
  { key: "employees", label: "Employees", description: "Employee directory, profiles and self-service." },
  { key: "leave", label: "Leave", description: "Leave types, balances, requests and approvals." },
  { key: "attendance", label: "Attendance", description: "Check-in/out, regularizations, remote work, reports and shifts." },
  { key: "org_chart", label: "Organization Chart", description: "The reporting hierarchy view." },
  { key: "settings", label: "Configure PeoplesHub", description: "App configuration (calendar, email, AI assistant) and organization settings (branding, time zone, week-off, year cycle, departments/designations)." },
  { key: "members", label: "Members", description: "Add members to the organization and manage access to AI assistants (MCP)." },
  { key: "roles", label: "Roles & permissions", description: "Custom access roles and permission assignment." },
] as const satisfies readonly PlanModuleDef[];

export type ModuleKey = (typeof PLAN_MODULES)[number]["key"];

export const ALL_MODULES: ModuleKey[] = PLAN_MODULES.map((m) => m.key);

export const MODULE_LABEL: Record<ModuleKey, string> = Object.fromEntries(
  PLAN_MODULES.map((m) => [m.key, m.label]),
) as Record<ModuleKey, string>;

const KNOWN_MODULES = new Set<string>(ALL_MODULES);
export const isModuleKey = (k: string): k is ModuleKey => KNOWN_MODULES.has(k);

/** Drops unknown keys (a module removed in a later release) and de-dupes. */
export const sanitizeModules = (keys: readonly string[]): ModuleKey[] => [...new Set(keys.filter(isModuleKey))];

export type SubscriptionStatus = "ACTIVE" | "DEACTIVATED";

/** The resolved access a member's organization has right now. Attached to every Session. */
export type PlanAccess = {
  planId: string;
  planName: string;
  status: SubscriptionStatus;
  /** status is ACTIVE and the expiry (if any) is still in the future. */
  active: boolean;
  modules: ModuleKey[];
  /** Active-employee cap; null = unlimited. */
  maxEmployees: number | null;
  /** ISO instant, or null for no expiry. */
  expiresAt: string | null;
};

/**
 * API prefixes that belong to a plan module. A disabled module returns 403 PLAN_MODULE_DISABLED
 * from the shared `route()` wrapper (src/lib/authz.ts). Lookups, self-service, notifications and
 * calendar stay ungated because several modules rely on them. Platform routes are never gated.
 */
const API_MODULE_RULES: { prefix: string; module: ModuleKey; methods?: string[] }[] = [
  { prefix: "/api/employees", module: "employees" },
  { prefix: "/api/org-chart", module: "org_chart" },
  { prefix: "/api/leave", module: "leave" },
  { prefix: "/api/attendance", module: "attendance" },
  { prefix: "/api/roles", module: "roles" },
  { prefix: "/api/organization/members", module: "members" },
  { prefix: "/api/organization/domain", module: "members" },
  { prefix: "/api/organization/email", module: "settings" },
  { prefix: "/api/organization/banner", module: "settings", methods: ["POST", "PATCH", "PUT", "DELETE"] },
  { prefix: "/api/organization", module: "settings", methods: ["POST", "PATCH", "PUT", "DELETE"] },
];

/** The plan module an API request needs, or null when the route is always available. */
export function moduleForApiPath(pathname: string, method: string): ModuleKey | null {
  const verb = method.toUpperCase();
  const rule = [...API_MODULE_RULES]
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  if (!rule) return null;
  if (rule.methods && !rule.methods.includes(verb)) return null;
  return rule.module;
}
