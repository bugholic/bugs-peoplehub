"use client";

import { useCallback, useEffect, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { Button, Card, CardTitle, Spinner } from "@/components/ui";
import { CalendarIcon, PinIcon } from "@/components/icons";
import { displayTimeZone, formatTime, todayIso } from "@/lib/dates";
import { GOOGLE_CALENDAR_SCOPE, type CalendarEvent, type CalendarFeed } from "@/lib/calendar-shared";

/**
 * Optional "Upcoming events" card. Asks first: nothing is requested from Google until the
 * person says yes here; then Google's own consent screen (through Clerk) grants read-only
 * calendar access. See src/lib/calendar.ts.
 */
export function useCalendarFeed() {
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setFeed(await apiFetch<CalendarFeed>("/api/calendar"));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);
  return { feed, setFeed, error, setError, reload: load };
}

type Calendar = ReturnType<typeof useCalendarFeed>;

export function CalendarCard({ calendar, className }: { calendar: Calendar; className?: string }) {
  const { user } = useUser();
  const { feed, setFeed, error, setError, reload } = calendar;
  const [busy, setBusy] = useState(false);

  async function setPreference(enabled: boolean) {
    const next = await apiFetch<CalendarFeed>("/api/calendar/preference", { method: "PUT", body: JSON.stringify({ enabled }) });
    setFeed(next);
    return next;
  }

  /** Records consent, then sends the person to Google to grant read-only calendar access. */
  async function connect() {
    setBusy(true);
    setError(null);
    try {
      const next = await setPreference(true);
      if (next.status !== "needs_permission") return;
      if (!user) throw new Error("Not signed in");
      const redirectUrl = window.location.href;
      const google = user.externalAccounts.find((a) => a.provider === "google");
      const account = google
        ? await google.reauthorize({ additionalScopes: [next.scope || GOOGLE_CALENDAR_SCOPE], redirectUrl })
        : await user.createExternalAccount({ strategy: "oauth_google", additionalScopes: [next.scope || GOOGLE_CALENDAR_SCOPE], redirectUrl });
      const url = account.verification?.externalVerificationRedirectURL;
      if (url) window.location.assign(url.toString());
      else await reload(); // already granted
    } catch (err) {
      setError(clerkError(err));
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    setBusy(true);
    try {
      await setPreference(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!feed) {
    return error ? (
      <Card className={className}>
        <CardTitle>Upcoming events</CardTitle>
        <p className="text-sm text-muted-foreground">{error}</p>
      </Card>
    ) : null;
  }
  if (feed.status === "declined" || feed.status === "disabled") return null;

  return (
    <Card className={className}>
      <CardTitle
        action={
          feed.status === "connected" || feed.status === "needs_permission" || feed.status === "error" ? (
            <button onClick={decline} disabled={busy} className="text-[13px] font-semibold text-muted-foreground hover:text-foreground">
              Turn off
            </button>
          ) : undefined
        }
      >
        Upcoming events
      </CardTitle>

      {feed.status === "not_asked" && (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            <CalendarIcon size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground">Show your calendar here?</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Optional. If you allow it, PeopleHub reads your Google Calendar (read-only) to list your meetings for the next 7 days on this page. Nothing is saved, and you can turn it off any time.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="secondary" size="sm" disabled={busy} onClick={decline}>Not now</Button>
            <Button size="sm" disabled={busy} onClick={connect}>{busy ? "Opening Google…" : "Allow calendar access"}</Button>
          </div>
        </div>
      )}

      {feed.status === "needs_permission" && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <p className="flex-1 text-[13px] text-muted-foreground">
            {feed.message ?? `PeopleHub needs permission from Google to read your calendar${feed.accountEmail ? ` (${feed.accountEmail})` : ""}.`}
          </p>
          <Button size="sm" disabled={busy} onClick={connect}>{busy ? "Opening Google…" : "Grant access"}</Button>
        </div>
      )}

      {feed.status === "error" && (
        <div className="flex items-center gap-3">
          <p className="flex-1 text-[13px] text-muted-foreground">{feed.message ?? "Couldn't load your calendar."}</p>
          <Button size="sm" variant="secondary" onClick={reload}>Retry</Button>
        </div>
      )}

      {feed.status === "connected" && <EventList events={feed.events} />}
      {busy && feed.status === "connected" && <Spinner />}
      {error && <p className="mt-3 text-[13px] text-destructive">{error}</p>}
    </Card>
  );
}

function EventList({ events }: { events: CalendarEvent[] }) {
  if (events.length === 0) return <p className="text-sm text-muted-foreground">Nothing on your calendar for the next 7 days.</p>;
  const groups = new Map<string, CalendarEvent[]>();
  for (const e of events) {
    const day = e.allDay ? e.start.slice(0, 10) : todayIso(new Date(e.start), displayTimeZone());
    groups.set(day, [...(groups.get(day) ?? []), e]);
  }
  return (
    <div className="space-y-4">
      {[...groups].map(([day, list]) => (
        <div key={day}>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{dayLabel(day)}</p>
          <ul className="divide-y divide-border">
            {list.map((e) => (
              <li key={e.id} className="flex items-start gap-3 py-2">
                <span className="w-24 shrink-0 pt-0.5 text-[13px] tabular-nums text-muted-foreground">
                  {e.allDay ? "All day" : `${formatTime(new Date(e.start))}–${formatTime(new Date(e.end))}`}
                </span>
                <span className="min-w-0 flex-1">
                  {e.htmlLink ? (
                    <a href={e.htmlLink} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-medium text-foreground hover:text-accent-foreground">
                      {e.title}
                    </a>
                  ) : (
                    <span className="block truncate text-sm font-medium text-foreground">{e.title}</span>
                  )}
                  {e.location && (
                    <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground"><PinIcon size={11} />{e.location}</span>
                  )}
                </span>
                {e.meetingUrl && (
                  <Button asChild size="sm" variant="secondary">
                    <a href={e.meetingUrl} target="_blank" rel="noopener noreferrer">Join</a>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function dayLabel(iso: string) {
  const today = todayIso();
  const tomorrow = todayIso(new Date(Date.now() + 86_400_000));
  if (iso === today) return "Today";
  if (iso === tomorrow) return "Tomorrow";
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

function clerkError(err: unknown): string {
  const e = err as { errors?: { longMessage?: string; message?: string }[] };
  return e?.errors?.[0]?.longMessage ?? e?.errors?.[0]?.message ?? errorMessage(err);
}
