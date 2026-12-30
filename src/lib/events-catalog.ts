/**
 * Default event tags and shared event types. Free of server-only imports: the Events
 * pages and mobile app use the same labels as the API.
 */

export const DEFAULT_EVENT_TAGS = [
  { name: "Birthday", systemKey: "BIRTHDAY" },
  { name: "Anniversary", systemKey: "ANNIVERSARY" },
  { name: "General", systemKey: "GENERAL" },
] as const;

export type SystemEventTagKey = (typeof DEFAULT_EVENT_TAGS)[number]["systemKey"];

export const SYSTEM_EVENT_TAG_KEYS = DEFAULT_EVENT_TAGS.map((t) => t.systemKey) as SystemEventTagKey[];

/** What an automatic event falls back to if its default tag has been deleted. */
export const automaticEventLabel = (key: "BIRTHDAY" | "ANNIVERSARY") =>
  key === "BIRTHDAY" ? "Birthday" : "Work anniversary";

export type EventPerson = {
  id: string;
  name: string;
  photoUrl: string | null;
  designation: string | null;
};

export type BirthdayEvent = EventPerson & {
  kind: "birthday";
  date: string;
};

export type AnniversaryEvent = EventPerson & {
  kind: "anniversary";
  date: string;
  years: number;
};

export type EventAnnouncement = {
  id: string;
  title: string;
  body: string | null;
  tagId: string;
  tag: { id: string; name: string; systemKey: string | null };
  author: EventPerson;
  createdAt: string;
  updatedAt: string;
};

export type EventTagItem = {
  id: string;
  name: string;
  systemKey: string | null;
  announcementCount: number;
};

export type EventsMonthResponse = {
  month: string;
  birthdays: BirthdayEvent[];
  anniversaries: AnniversaryEvent[];
  announcements: EventAnnouncement[];
  tags: EventTagItem[];
  canPost: boolean;
};
