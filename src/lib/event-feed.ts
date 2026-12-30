import { todayIso } from "./dates";
import type { AnniversaryEvent, BirthdayEvent, EventAnnouncement } from "./events-catalog";

/**
 * The Events page feed: birthdays, work anniversaries and announcements merged into one list,
 * newest first. Free of server-only imports. Celebrations become posts on the day itself, so
 * nothing dated after `today` is included.
 */

export type FeedPost =
  | { key: string; day: string; kind: "announcement"; announcement: EventAnnouncement }
  | { key: string; day: string; kind: "birthday"; celebration: BirthdayEvent }
  | { key: string; day: string; kind: "anniversary"; celebration: AnniversaryEvent };

/** `YYYY-MM` moved by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1 + delta, 1)).toISOString().slice(0, 7);
}

/** `count` months ending with `last`, newest first. */
export function monthsBack(last: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(last, -i));
}

export function buildEventFeed({
  celebrations,
  announcements,
  today,
  sinceMonth,
  timeZone,
}: {
  celebrations: (BirthdayEvent | AnniversaryEvent)[];
  announcements: EventAnnouncement[];
  /** Today as `YYYY-MM-DD` in the viewer's zone. */
  today: string;
  /** Oldest `YYYY-MM` whose celebrations are loaded; older announcements wait for it. Null shows them all. */
  sinceMonth: string | null;
  timeZone?: string;
}): FeedPost[] {
  const posts: FeedPost[] = [];
  for (const announcement of announcements) {
    const day = todayIso(new Date(announcement.createdAt), timeZone);
    if (sinceMonth && day.slice(0, 7) < sinceMonth) continue;
    posts.push({ key: `announcement-${announcement.id}`, day, kind: "announcement", announcement });
  }
  for (const c of celebrations) {
    if (c.date > today) continue;
    const base = { key: `${c.kind}-${c.id}-${c.date}`, day: c.date };
    posts.push(c.kind === "birthday" ? { ...base, kind: c.kind, celebration: c } : { ...base, kind: c.kind, celebration: c });
  }
  return posts.sort(comparePosts);
}

/** Newest day first; within a day, announcements (newest first) come before celebrations (by name). */
function comparePosts(a: FeedPost, b: FeedPost): number {
  if (a.day !== b.day) return a.day < b.day ? 1 : -1;
  if (a.kind === "announcement" && b.kind === "announcement") return b.announcement.createdAt.localeCompare(a.announcement.createdAt);
  if (a.kind === "announcement") return -1;
  if (b.kind === "announcement") return 1;
  return a.celebration.name.localeCompare(b.celebration.name) || a.key.localeCompare(b.key);
}
