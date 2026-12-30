import { db, dbUnscoped } from "./db";
import { organizationTimeZone } from "./timezone";
import { todayIso } from "./dates";
import {
  DEFAULT_EVENT_TAGS,
  type AnniversaryEvent,
  type BirthdayEvent,
  type EventAnnouncement,
  type EventPerson,
  type EventTagItem,
} from "./events-catalog";

/**
 * Events data: birthdays from EmployeeProfile.dateOfBirth, work anniversaries from
 * Employee.joinDate, and tagged announcements. Automatic events are computed, not stored,
 * so they follow profile edits immediately. Default tags are seeded once per organization
 * (Organization.eventTagsSeeded) and stay linked by `systemKey` after a rename.
 */

export async function ensureEventTags(organizationId: string): Promise<void> {
  const org = await dbUnscoped.organization.findUnique({
    where: { id: organizationId },
    select: { eventTagsSeeded: true },
  });
  if (!org || org.eventTagsSeeded) return;

  await dbUnscoped.$transaction(async (tx) => {
    // The conditional update claims the seed, so two simultaneous first reads create only one set.
    const claimed = await tx.organization.updateMany({
      where: { id: organizationId, eventTagsSeeded: false },
      data: { eventTagsSeeded: true },
    });
    if (claimed.count === 0) return;
    await tx.eventTag.createMany({
      data: DEFAULT_EVENT_TAGS.map((tag) => ({ organizationId, name: tag.name, systemKey: tag.systemKey })),
    });
  });
}

export function isEventMonth(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export async function currentEventMonth(): Promise<string> {
  return todayIso(new Date(), await organizationTimeZone()).slice(0, 7);
}

type EventEmployeeRow = {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  joinDate: Date;
  designation: { name: string } | null;
  profile: { dateOfBirth: Date | null } | null;
};

const eventEmployeeSelect = {
  id: true,
  firstName: true,
  lastName: true,
  photoUrl: true,
  joinDate: true,
  designation: { select: { name: true } },
  profile: { select: { dateOfBirth: true } },
} as const;

export function eventEmployees(): Promise<EventEmployeeRow[]> {
  return db.employee.findMany({
    where: { status: "ACTIVE" },
    select: eventEmployeeSelect,
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
}

function person(row: Pick<EventEmployeeRow, "id" | "firstName" | "lastName" | "photoUrl" | "designation">): EventPerson {
  return {
    id: row.id,
    name: `${row.firstName} ${row.lastName}`.trim(),
    photoUrl: row.photoUrl,
    designation: row.designation?.name ?? null,
  };
}

/** The observed date in `year` for a month/day, clamping Feb 29 to Feb 28 in non-leap years. */
function occurrenceInYear(year: number, month: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

/** Birthdays and work anniversaries in a `YYYY-MM` month, sorted by date then name. */
export function buildEventMonth(employees: EventEmployeeRow[], month: string): { birthdays: BirthdayEvent[]; anniversaries: AnniversaryEvent[] } {
  const [year, monthNumber] = month.split("-").map(Number);

  const birthdays: BirthdayEvent[] = [];
  const anniversaries: AnniversaryEvent[] = [];
  for (const row of employees) {
    const dob = row.profile?.dateOfBirth;
    if (dob && dob.getUTCMonth() + 1 === monthNumber) {
      birthdays.push({
        ...person(row),
        kind: "birthday",
        date: occurrenceInYear(year, monthNumber, dob.getUTCDate()),
      });
    }
    if (row.joinDate.getUTCMonth() + 1 === monthNumber) {
      const years = year - row.joinDate.getUTCFullYear();
      if (years > 0) {
        anniversaries.push({
          ...person(row),
          kind: "anniversary",
          date: occurrenceInYear(year, monthNumber, row.joinDate.getUTCDate()),
          years,
        });
      }
    }
  }

  const order = (a: { date: string; name: string }, b: { date: string; name: string }) =>
    a.date.localeCompare(b.date) || a.name.localeCompare(b.name);
  birthdays.sort(order);
  anniversaries.sort(order);
  return { birthdays, anniversaries };
}

const announcementInclude = {
  tag: { select: { id: true, name: true, systemKey: true } },
  author: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      photoUrl: true,
      designation: { select: { name: true } },
    },
  },
} as const;

export function serializeAnnouncement(
  row: {
    id: string;
    title: string;
    body: string | null;
    tagId: string;
    tag: { id: string; name: string; systemKey: string | null };
    author: { id: string; firstName: string; lastName: string; photoUrl: string | null; designation: { name: string } | null };
    createdAt: Date;
    updatedAt: Date;
  },
): EventAnnouncement {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    tagId: row.tagId,
    tag: row.tag,
    author: person(row.author),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function listAnnouncements(take = 50) {
  return db.announcement.findMany({
    include: announcementInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
}

export function findAnnouncement(id: string) {
  return db.announcement.findUnique({ where: { id }, include: announcementInclude });
}

const tagRank = new Map(DEFAULT_EVENT_TAGS.map((tag, index) => [tag.systemKey as string, index]));

export function serializeTag(row: { id: string; name: string; systemKey: string | null; _count: { announcements: number } }): EventTagItem {
  return {
    id: row.id,
    name: row.name,
    systemKey: row.systemKey,
    announcementCount: row._count.announcements,
  };
}

export function compareTags(a: { name: string; systemKey: string | null }, b: { name: string; systemKey: string | null }): number {
  const ar = a.systemKey ? (tagRank.get(a.systemKey) ?? 99) : 100;
  const br = b.systemKey ? (tagRank.get(b.systemKey) ?? 99) : 100;
  return ar - br || a.name.localeCompare(b.name);
}

export function listEventTags() {
  return db.eventTag.findMany({ include: { _count: { select: { announcements: true } } } });
}

export async function eventTagsWithCounts(organizationId: string): Promise<EventTagItem[]> {
  await ensureEventTags(organizationId);
  const rows = await listEventTags();
  return rows.map(serializeTag).sort(compareTags);
}
