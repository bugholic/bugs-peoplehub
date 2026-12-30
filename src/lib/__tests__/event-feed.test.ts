import { describe, expect, it } from "vitest";
import { buildEventFeed, monthsBack, shiftMonth } from "../event-feed";
import type { AnniversaryEvent, BirthdayEvent, EventAnnouncement } from "../events-catalog";

const person = (id: string, name: string) => ({ id, name, photoUrl: null, designation: null });
const birthday = (id: string, name: string, date: string): BirthdayEvent => ({ ...person(id, name), kind: "birthday", date });
const anniversary = (id: string, name: string, date: string): AnniversaryEvent => ({ ...person(id, name), kind: "anniversary", date, years: 3 });
const announcement = (id: string, createdAt: string): EventAnnouncement => ({
  id,
  title: id,
  body: null,
  tagId: "t",
  tag: { id: "t", name: "General", systemKey: "GENERAL" },
  author: person("author", "Author"),
  createdAt,
  updatedAt: createdAt,
});

const base = { today: "2026-12-30", sinceMonth: "2026-11", timeZone: "UTC" };

describe("buildEventFeed", () => {
  it("mixes every kind into one list, newest first", () => {
    const feed = buildEventFeed({
      ...base,
      celebrations: [birthday("b", "Zara", "2026-12-30"), birthday("c", "Amit", "2026-12-01"), anniversary("d", "Mia", "2026-12-20")],
      announcements: [announcement("early", "2026-12-30T08:00:00.000Z"), announcement("late", "2026-12-30T10:00:00.000Z"), announcement("mid", "2026-12-10T10:00:00.000Z")],
    });
    expect(feed.map((p) => p.key)).toEqual([
      "announcement-late",
      "announcement-early",
      "birthday-b-2026-12-30",
      "anniversary-d-2026-12-20",
      "announcement-mid",
      "birthday-c-2026-12-01",
    ]);
  });

  it("leaves out celebrations that haven't happened yet", () => {
    const feed = buildEventFeed({ ...base, celebrations: [birthday("b", "Zara", "2026-12-31")], announcements: [] });
    expect(feed).toEqual([]);
  });

  it("keeps the same person's birthday and anniversary on one day as two posts", () => {
    const feed = buildEventFeed({ ...base, celebrations: [birthday("b", "Zara", "2026-12-05"), anniversary("b", "Zara", "2026-12-05")], announcements: [] });
    expect(new Set(feed.map((p) => p.key)).size).toBe(2);
  });

  it("holds back announcements older than the loaded months, and shows them all without a limit", () => {
    const announcements = [announcement("old", "2026-10-31T10:00:00.000Z"), announcement("new", "2026-11-01T10:00:00.000Z")];
    expect(buildEventFeed({ ...base, celebrations: [], announcements }).map((p) => p.key)).toEqual(["announcement-new"]);
    expect(buildEventFeed({ ...base, sinceMonth: null, celebrations: [], announcements })).toHaveLength(2);
  });

  it("dates announcements in the viewer's time zone", () => {
    const [post] = buildEventFeed({ ...base, timeZone: "Asia/Kolkata", celebrations: [], announcements: [announcement("a", "2026-12-29T20:00:00.000Z")] });
    expect(post.day).toBe("2026-12-30");
  });
});

describe("month helpers", () => {
  it("crosses year boundaries", () => {
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(monthsBack("2027-01", 3)).toEqual(["2027-01", "2026-12", "2026-11"]);
  });
});
