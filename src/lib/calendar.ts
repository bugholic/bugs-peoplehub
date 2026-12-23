import { APIError } from "better-auth/api";
import { auth } from "./auth";
import { db, dbUnscoped } from "./db";
import {
  GOOGLE_CALENDAR_READ_SCOPES,
  GOOGLE_CALENDAR_SCOPE,
  type CalendarEvent,
  type CalendarFeed,
  type CalendarStatus,
} from "./calendar-shared";

/**
 * Upcoming events on the home screen, from the person's own Google Calendar.
 *
 * Consent is explicit and two-step: the person first opts in on the home screen
 * (`Employee.calendarOptIn`), then the client asks Google, through Better Auth, for the
 * read-only calendar scope on their Google account (incremental authorization via
 * `authClient.linkSocial({ scopes })`). Until they opt in we never call Google. Tokens live in
 * the person's Better Auth `Account` row, which refreshes the access token when it expires.
 */

export const DAYS_AHEAD = 7;
const MAX_EVENTS = 10;

const feed = (status: CalendarStatus, extra: Partial<CalendarFeed> = {}): CalendarFeed => ({
  status,
  provider: "google",
  events: [],
  accountEmail: null,
  scope: GOOGLE_CALENDAR_SCOPE,
  ...extra,
});

type GoogleEvent = {
  id?: string;
  status?: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  eventType?: string;
};

/** Google Calendar API event -> our shape; null for cancelled, declined or working-location entries. */
export function mapGoogleEvent(e: GoogleEvent): CalendarEvent | null {
  if (!e.id || e.status === "cancelled") return null;
  if (e.eventType === "workingLocation" || e.eventType === "outOfOffice" || e.eventType === "focusTime") return null;
  if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) return null;
  const start = e.start?.dateTime ?? e.start?.date;
  const end = e.end?.dateTime ?? e.end?.date ?? start;
  if (!start || !end) return null;
  const video = e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri;
  return {
    id: e.id,
    title: e.summary?.trim() || "(No title)",
    start,
    end,
    allDay: !e.start?.dateTime,
    location: e.location?.trim() || null,
    meetingUrl: e.hangoutLink ?? video ?? null,
    htmlLink: e.htmlLink ?? null,
  };
}

export const hasCalendarScope = (scopes: readonly string[] | undefined) =>
  !!scopes?.some((s) => GOOGLE_CALENDAR_READ_SCOPES.includes(s));

const googleAccount = (userId: string) =>
  dbUnscoped.account.findFirst({
    where: { userId, providerId: "google" },
    select: { id: true, scope: true, idToken: true },
    orderBy: { updatedAt: "desc" },
  });

/** The email claim of the Google ID token we were issued (display only, so not re-verified). */
function emailFromIdToken(idToken: string | null): string | null {
  try {
    const payload = idToken?.split(".")[1];
    if (!payload) return null;
    const email = (JSON.parse(Buffer.from(payload, "base64url").toString()) as { email?: unknown }).email;
    return typeof email === "string" ? email : null;
  } catch {
    return null;
  }
}

/** Lists the next `DAYS_AHEAD` days of events from the primary calendar. */
export async function fetchGoogleEvents(token: string, now = new Date()): Promise<{ ok: true; events: CalendarEvent[] } | { ok: false; status: number }> {
  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: new Date(now.getTime() + DAYS_AHEAD * 86_400_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: String(MAX_EVENTS * 2), // room for declined/cancelled ones we drop
  });
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });
  if (!res.ok) return { ok: false, status: res.status };
  const body = (await res.json()) as { items?: GoogleEvent[] };
  const events = (body.items ?? []).map(mapGoogleEvent).filter((e): e is CalendarEvent => e !== null).slice(0, MAX_EVENTS);
  return { ok: true, events };
}

/** Whether the organization allows the calendar card at all (Settings → Google Calendar). No row yet = on. */
export async function calendarEnabledFor(organizationId: string): Promise<boolean> {
  const org = await dbUnscoped.organization.findUnique({ where: { id: organizationId }, select: { calendarEnabled: true } });
  return org?.calendarEnabled ?? true;
}

/** The home-screen feed for the signed-in person. Never throws. */
export async function calendarFeed(session: { userId: string; employeeId: string; organizationId: string }): Promise<CalendarFeed> {
  if (!(await calendarEnabledFor(session.organizationId))) return feed("disabled");
  const me = await db.employee.findUnique({ where: { id: session.employeeId }, select: { calendarOptIn: true } });
  if (me?.calendarOptIn == null) return feed("not_asked");
  if (me.calendarOptIn === false) return feed("declined");

  let accountEmail: string | null = null;
  try {
    const account = await googleAccount(session.userId);
    if (!account) return feed("needs_permission", { message: "Connect your Google account to show your calendar." });
    accountEmail = emailFromIdToken(account.idToken);
    // Scopes are stored comma-separated; if none are recorded, let Google decide.
    if (account.scope && !hasCalendarScope(account.scope.split(/[ ,]+/))) return feed("needs_permission", { accountEmail });

    const { accessToken } = await auth.api.getAccessToken({ body: { accountId: account.id, userId: session.userId } });
    if (!accessToken) return feed("needs_permission", { accountEmail });

    const res = await fetchGoogleEvents(accessToken);
    if (res.ok) return feed("connected", { events: res.events, accountEmail });
    if (res.status === 401 || res.status === 403) return feed("needs_permission", { accountEmail });
    return feed("error", { accountEmail, message: "Google Calendar didn't respond. Try again in a moment." });
  } catch (err) {
    // Better Auth answers 4xx when it can't hand back a Google token (no refresh token, grant
    // revoked or expired). Retrying won't help; the person has to grant access again.
    if (err instanceof APIError && err.statusCode >= 400 && err.statusCode < 500) {
      console.warn("calendar token unavailable", err.statusCode, err.body?.code);
      return feed("needs_permission", { accountEmail, message: "Your Google connection expired. Grant access again to show your calendar." });
    }
    console.error("calendar feed failed", err);
    return feed("error", { message: "Couldn't load your calendar. Try again in a moment." });
  }
}

export async function setCalendarOptIn(employeeId: string, enabled: boolean) {
  await db.employee.update({ where: { id: employeeId }, data: { calendarOptIn: enabled } });
}
