/**
 * What the activity log records (src/lib/activity.ts). An action key is "<category>.<event>", so
 * filtering by category is a prefix match. Shared with the /activity page: keep it free of server imports.
 */

export const ACTIVITY_CATEGORIES = [
  { key: "employees", label: "Employees" },
  { key: "leave", label: "Leave" },
  { key: "attendance", label: "Attendance" },
  { key: "organization", label: "Organization settings" },
  { key: "members", label: "Members" },
  { key: "roles", label: "Roles & permissions" },
  { key: "policies", label: "Policies" },
  { key: "events", label: "Events" },
  { key: "access", label: "Sign-ins" },
  { key: "subscription", label: "Subscription" },
] as const;

export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number]["key"];
export const ACTIVITY_CATEGORY_KEYS = ACTIVITY_CATEGORIES.map((c) => c.key) as [ActivityCategory, ...ActivityCategory[]];

export type ActivityAction = `${ActivityCategory}.${string}`;

export const categoryLabel = (action: string) =>
  ACTIVITY_CATEGORIES.find((c) => action.startsWith(`${c.key}.`))?.label ?? action;

/** Where an action came from: a person in the app, their AI assistant (MCP), a scheduled job, or the platform operator. */
export const ACTIVITY_SOURCES = ["APP", "AI_ASSISTANT", "SYSTEM", "PLATFORM"] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];
export const SOURCE_LABEL: Record<ActivitySource, string> = {
  APP: "App",
  AI_ASSISTANT: "AI assistant",
  SYSTEM: "Automatic",
  PLATFORM: "Platform",
};

/** One changed field, already formatted for display; null = empty. */
export type ActivityChange = { field: string; from: string | null; to: string | null };

export type ActivityItem = {
  id: string;
  action: string;
  source: ActivitySource;
  /** `id` is null for the system, the platform operator and people without an employee record yet. */
  actor: { id: string | null; name: string };
  target: { id: string | null; name: string } | null;
  summary: string;
  changes: ActivityChange[];
  createdAt: string;
};
