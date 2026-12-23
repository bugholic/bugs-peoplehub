import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "org_test_calendar";
let token: string | null = null;
let tokenError: Error | null = null;
vi.mock("../request-auth", () => ({ getRequestIdentity: async () => ({ organizationId: ORG }) }));
vi.mock("../auth", () => ({
  auth: {
    api: {
      getAccessToken: async () => {
        if (tokenError) throw tokenError;
        return { accessToken: token };
      },
    },
  },
}));

import { db, dbUnscoped } from "../db";
import { APIError } from "better-auth/api";
import { deleteUsers, seedMembers } from "./seed-org";
import { calendarEnabledFor, calendarFeed, hasCalendarScope, mapGoogleEvent, setCalendarOptIn } from "../calendar";
import { GOOGLE_CALENDAR_SCOPE } from "../calendar-shared";
import { parseIsoDate } from "../dates";

describe("mapGoogleEvent", () => {
  it("maps a timed event with a Meet link", () => {
    expect(
      mapGoogleEvent({
        id: "1",
        summary: " Standup ",
        start: { dateTime: "2026-12-14T09:30:00+05:30" },
        end: { dateTime: "2026-12-14T09:45:00+05:30" },
        hangoutLink: "https://meet.google.com/abc",
        htmlLink: "https://calendar.google.com/e/1",
      }),
    ).toEqual({
      id: "1",
      title: "Standup",
      start: "2026-12-14T09:30:00+05:30",
      end: "2026-12-14T09:45:00+05:30",
      allDay: false,
      location: null,
      meetingUrl: "https://meet.google.com/abc",
      htmlLink: "https://calendar.google.com/e/1",
    });
  });

  it("marks all-day events and falls back to another conference link", () => {
    const e = mapGoogleEvent({
      id: "2",
      start: { date: "2026-12-15" },
      end: { date: "2026-12-16" },
      conferenceData: { entryPoints: [{ entryPointType: "phone", uri: "tel:1" }, { entryPointType: "video", uri: "https://zoom.us/j/1" }] },
    });
    expect(e).toMatchObject({ title: "(No title)", allDay: true, meetingUrl: "https://zoom.us/j/1" });
  });

  it("drops cancelled, declined and working-location entries", () => {
    const base = { id: "3", start: { date: "2026-12-15" }, end: { date: "2026-12-16" } };
    expect(mapGoogleEvent({ ...base, status: "cancelled" })).toBeNull();
    expect(mapGoogleEvent({ ...base, attendees: [{ self: true, responseStatus: "declined" }] })).toBeNull();
    expect(mapGoogleEvent({ ...base, eventType: "workingLocation" })).toBeNull();
    expect(mapGoogleEvent({ ...base, attendees: [{ self: false, responseStatus: "declined" }] })).not.toBeNull();
  });

  it("accepts any calendar read scope", () => {
    expect(hasCalendarScope([GOOGLE_CALENDAR_SCOPE])).toBe(true);
    expect(hasCalendarScope(["https://www.googleapis.com/auth/calendar.readonly"])).toBe(true);
    expect(hasCalendarScope(["openid", "email"])).toBe(false);
    expect(hasCalendarScope(undefined)).toBe(false);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("calendarFeed (against the DB)", () => {
  let employeeId: string;
  const fetchMock = vi.fn();
  const session = () => ({ userId: "cal_user", employeeId, organizationId: ORG });

  /** A linked Google account with `scopes`, or none. The ID token only carries the email we display. */
  async function connectGoogle(scopes: string[] | null) {
    await dbUnscoped.account.deleteMany({ where: { userId: "cal_user" } });
    token = scopes ? "t" : null;
    if (!scopes) return;
    const idToken = `x.${Buffer.from(JSON.stringify({ email: "me@g.test" })).toString("base64url")}.y`;
    await dbUnscoped.account.create({ data: { id: "cal_account", userId: "cal_user", providerId: "google", accountId: "g1", scope: scopes.join(","), idToken } });
  }

  beforeAll(async () => {
    await deleteUsers(["cal_user"]);
    await seedMembers(ORG, { cal_user: "member" });
    await dbUnscoped.employee.deleteMany({ where: { organizationId: ORG } });
    employeeId = (await db.employee.create({ data: { empCode: "c1", firstName: "C", lastName: "T", email: "c@t.test", joinDate: parseIsoDate("2025-01-01") } })).id;
    vi.stubGlobal("fetch", fetchMock);
  });
  beforeEach(() => fetchMock.mockReset());
  afterAll(async () => {
    vi.unstubAllGlobals();
    await deleteUsers(["cal_user"]);
    await dbUnscoped.organization.deleteMany({ where: { id: ORG } });
    await dbUnscoped.employee.deleteMany({ where: { organizationId: ORG } });
    await dbUnscoped.$disconnect();
  });

  it("asks first: never calls Google before the person opts in", async () => {
    await connectGoogle([GOOGLE_CALENDAR_SCOPE]);
    expect((await calendarFeed(session())).status).toBe("not_asked");
    await setCalendarOptIn(employeeId, false);
    expect((await calendarFeed(session())).status).toBe("declined");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("needs permission when the Google token lacks the calendar scope", async () => {
    await setCalendarOptIn(employeeId, true);
    await connectGoogle(["openid", "email"]);
    expect(await calendarFeed(session())).toMatchObject({ status: "needs_permission", scope: GOOGLE_CALENDAR_SCOPE, accountEmail: "me@g.test" });
    await connectGoogle(null);
    expect((await calendarFeed(session())).status).toBe("needs_permission");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists events once granted, and treats a revoked grant (401) as needs_permission", async () => {
    await connectGoogle([GOOGLE_CALENDAR_SCOPE]);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [{ id: "a", summary: "Review", start: { dateTime: "2026-12-14T10:00:00Z" }, end: { dateTime: "2026-12-14T11:00:00Z" } }] }), { status: 200 }),
    );
    const feed = await calendarFeed(session());
    expect(feed.status).toBe("connected");
    expect(feed.events.map((e) => e.title)).toEqual(["Review"]);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/calendars/primary/events?");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer t");

    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    expect((await calendarFeed(session())).status).toBe("needs_permission");
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    expect((await calendarFeed(session())).status).toBe("error");
  });

  it("is disabled org-wide without touching Google, and keeps each person's choice for later", async () => {
    await setCalendarOptIn(employeeId, true);
    await connectGoogle([GOOGLE_CALENDAR_SCOPE]);
    await dbUnscoped.organization.upsert({ where: { id: ORG }, create: { id: ORG, slug: ORG, name: "Cal", empPrefix: "C", calendarEnabled: false }, update: { calendarEnabled: false } });
    try {
      expect(await calendarEnabledFor(ORG)).toBe(false);
      expect((await calendarFeed(session())).status).toBe("disabled");
      expect(fetchMock).not.toHaveBeenCalled();
      expect((await db.employee.findUnique({ where: { id: employeeId } }))?.calendarOptIn).toBe(true);
    } finally {
      await dbUnscoped.organization.delete({ where: { id: ORG } });
    }
    expect(await calendarEnabledFor(ORG)).toBe(true);
  });

  it("asks Google access again when no token can be returned (4xx)", async () => {
    await setCalendarOptIn(employeeId, true);
    tokenError = new APIError("BAD_REQUEST", { message: "x", code: "REFRESH_TOKEN_NOT_FOUND" });
    try {
      expect(await calendarFeed(session())).toMatchObject({ status: "needs_permission", accountEmail: "me@g.test" });
    } finally {
      tokenError = null;
    }
  });
});
