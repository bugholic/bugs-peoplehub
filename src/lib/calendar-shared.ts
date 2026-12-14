/**
 * Calendar types and constants shared by the server, the web dashboard and (as a spec)
 * the mobile app. Keep free of server-only imports.
 */

/** Read-only access to event details; requested only after the person opts in. */
export const GOOGLE_CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";

/** Any of these granted scopes is enough to list events. */
export const GOOGLE_CALENDAR_READ_SCOPES = [
  GOOGLE_CALENDAR_SCOPE,
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar",
];

/**
 * - `disabled`: an admin turned calendar access off for the organization (Settings); show nothing, offer nothing.
 * - `not_asked`: never asked; show the opt-in prompt and do not touch Google.
 * - `declined`: the person said no; show nothing (they can turn it on again).
 * - `needs_permission`: opted in, but Google hasn't granted the calendar scope (yet, or any more).
 * - `connected`: `events` holds the upcoming events.
 * - `error`: Google couldn't be reached; try again later.
 */
export type CalendarStatus = "disabled" | "not_asked" | "declined" | "needs_permission" | "connected" | "error";

export type CalendarEvent = {
  id: string;
  title: string;
  /** ISO datetime, or YYYY-MM-DD for all-day events. */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  /** Video call link (Google Meet or another conference), if any. */
  meetingUrl: string | null;
  /** Opens the event in Google Calendar. */
  htmlLink: string | null;
};

export type CalendarFeed = {
  status: CalendarStatus;
  provider: "google";
  /** Present when the status is `connected`. */
  events: CalendarEvent[];
  /** Google account the events come from, when known. */
  accountEmail: string | null;
  /** The scope the client must request (Clerk `additionalScopes`) when status is `needs_permission`. */
  scope: string;
  message?: string;
};
