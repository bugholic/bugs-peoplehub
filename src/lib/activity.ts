import type { ActivityLog, Prisma } from "@/generated/prisma/client";
import { employeeTarget, recordActivity, type ActivityEntry } from "./activity-record";
import { currentOrganizationId, db } from "./db";
import { formatDate, toIsoDate } from "./dates";
import type { ActivityCategory, ActivityChange, ActivityItem, ActivitySource } from "./activity-catalog";
import type { Session } from "./session";

export { employeeTarget, personName, recordActivity, type ActivityEntry } from "./activity-record";

/**
 * The organization's activity log (docs/TODO.md T22): one row per thing somebody did, written by
 * the API routes after the change has been saved, and read by organization admins on /activity.
 *
 * - Append-only: nothing in the app updates or deletes a row (only deleting the organization does).
 * - Names are copied in and there are no foreign keys, so an entry still reads right later.
 * - Best effort, like notify(): a failure is logged, never thrown, because the change has already been made.
 * - Never put secrets, identity / bank / personal profile values, leave reasons or coordinates in an entry.
 *
 * activity-coverage.test.ts fails when a mutating route neither records activity nor is listed as exempt.
 */

/** Records something the signed-in person just did. */
export const logActivity = (session: Session, entry: ActivityEntry) =>
  recordActivity(session.organizationId, { id: session.employeeId, name: session.name }, session.viaAssistant ? "AI_ASSISTANT" : "APP", entry);

/** Same, for an edit: skipped when nothing actually changed. */
export async function logChanges(session: Session, entry: ActivityEntry & { changes: ActivityChange[] }) {
  if (entry.changes.length) await logActivity(session, entry);
}

/** Something a job did, in the organization the job is bound to. */
export const logSystemActivity = async (entry: ActivityEntry) =>
  recordActivity(await currentOrganizationId(), { name: "PeopleHub" }, "SYSTEM", entry);

/** The platform operator acting on an organization. Their identity stays in the platform's own records. */
export const logPlatformActivity = (organizationId: string, entry: ActivityEntry) =>
  recordActivity(organizationId, { name: "Platform administrator" }, "PLATFORM", entry);

// ---------- Wording ----------

/** The person an entry is about, by id. */
export async function employeeTargetById(id: string) {
  const e = await db.employee.findUnique({ where: { id }, select: { id: true, firstName: true, lastName: true } });
  return e ? employeeTarget(e) : { id, name: "Unknown employee" };
}

function show(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value instanceof Date) return formatDate(toIsoDate(value));
  return String(value);
}

/** The fields in `labels` whose displayed value differs. Missing `before` = everything set is new. */
export function diffFields<K extends string>(
  labels: Record<K, string>,
  before: Partial<Record<NoInfer<K>, unknown>>,
  after: Partial<Record<NoInfer<K>, unknown>>,
): ActivityChange[] {
  return (Object.keys(labels) as K[])
    .map((key) => ({ field: labels[key], from: show(before[key]), to: show(after[key]) }))
    .filter((c) => c.from !== c.to);
}

/** What was added to and removed from a list, e.g. a role's permissions. */
export function diffList(what: string, before: readonly string[], after: readonly string[]): ActivityChange[] {
  const added = after.filter((x) => !before.includes(x));
  const removed = before.filter((x) => !after.includes(x));
  return [
    ...(added.length ? [{ field: `${what} added`, from: null, to: added.join(", ") }] : []),
    ...(removed.length ? [{ field: `${what} removed`, from: removed.join(", "), to: null }] : []),
  ];
}

export const dateRange = (from: string, to: string) => (from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`);

// ---------- Reading ----------

export type ActivityQuery = {
  category?: ActivityCategory;
  source?: ActivitySource;
  /** Entries by this employee or about them. */
  employeeId?: string;
  q?: string;
  /** Instants: from inclusive, to exclusive. */
  from?: Date;
  to?: Date;
  /** Id of the last entry already shown. */
  cursor?: string;
  limit: number;
};

/** Newest first, keyset-paged so entries written while someone is paging don't shift the pages. */
export async function listActivity(query: ActivityQuery): Promise<{ items: ActivityItem[]; nextCursor: string | null }> {
  const contains = query.q ? { contains: query.q, mode: "insensitive" as const } : undefined;
  const and: Prisma.ActivityLogWhereInput[] = [];
  if (query.employeeId) and.push({ OR: [{ actorId: query.employeeId }, { targetId: query.employeeId }] });
  if (contains) and.push({ OR: [{ summary: contains }, { actorName: contains }, { targetName: contains }] });
  if (query.cursor) {
    const last = await db.activityLog.findUnique({ where: { id: query.cursor }, select: { id: true, createdAt: true } });
    if (!last) return { items: [], nextCursor: null };
    and.push({ OR: [{ createdAt: { lt: last.createdAt } }, { createdAt: last.createdAt, id: { lt: last.id } }] });
  }

  const rows = await db.activityLog.findMany({
    where: {
      source: query.source,
      ...(query.category ? { action: { startsWith: `${query.category}.` } } : {}),
      ...(query.from || query.to ? { createdAt: { gte: query.from, lt: query.to } } : {}),
      AND: and,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: query.limit + 1,
  });
  const page = rows.slice(0, query.limit);
  return { items: page.map(serializeActivity), nextCursor: rows.length > query.limit ? page[page.length - 1].id : null };
}

function serializeActivity(r: ActivityLog): ActivityItem {
  return {
    id: r.id,
    action: r.action,
    source: r.source as ActivitySource,
    actor: { id: r.actorId, name: r.actorName },
    target: r.targetName === null ? null : { id: r.targetId, name: r.targetName },
    summary: r.summary,
    changes: (r.changes ?? []) as ActivityChange[],
    createdAt: r.createdAt.toISOString(),
  };
}
