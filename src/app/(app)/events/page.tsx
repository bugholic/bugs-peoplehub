"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PenLine, Tags } from "lucide-react";
import { useConfirm } from "@/components/confirm-dialog";
import { Alert, Button, Card, EmptyState, PageHeader, Spinner } from "@/components/ui";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { displayTimeZone, todayIso } from "@/lib/dates";
import { buildEventFeed, monthsBack, shiftMonth } from "@/lib/event-feed";
import type { AnniversaryEvent, BirthdayEvent, EventAnnouncement, EventsMonthResponse } from "@/lib/events-catalog";
import { AnnouncementPost, CelebrationPost } from "./feed-post";
import { PostForm } from "./post-form";
import { TagDialog } from "./tag-dialog";

/** Months of celebrations fetched at a time, and how far back the feed goes. */
const PAGE_MONTHS = 3;
const MAX_MONTHS = 12;

type Celebration = BirthdayEvent | AnniversaryEvent;

const fetchMonth = (month: string) => apiFetch<EventsMonthResponse>(`/api/events?month=${month}`, { cache: "no-store" });
const celebrationsOf = (data: EventsMonthResponse): Celebration[] => [...data.birthdays, ...data.anniversaries];

function monthTitle(month: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

export default function EventsPage() {
  const [thisMonth] = useState(() => todayIso().slice(0, 7));
  const [latest, setLatest] = useState<EventsMonthResponse | null>(null);
  const [celebrations, setCelebrations] = useState<Celebration[]>([]);
  const [monthCount, setMonthCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [managingTags, setManagingTags] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirm, confirmDialog] = useConfirm();

  useEffect(() => {
    let stale = false;
    Promise.all(monthsBack(thisMonth, PAGE_MONTHS).map(fetchMonth)).then(
      (months) => {
        if (stale) return;
        setLatest(months[0]);
        setCelebrations(months.flatMap(celebrationsOf));
        setMonthCount(PAGE_MONTHS);
      },
      (err) => {
        if (!stale) setError(errorMessage(err));
      },
    );
    return () => {
      stale = true;
    };
  }, [thisMonth, attempt]);

  /** Announcements and tags come with every month, so one request refreshes them after a change. */
  const refresh = useCallback(async () => setLatest(await fetchMonth(thisMonth)), [thisMonth]);

  async function loadOlder() {
    setLoadingOlder(true);
    setError(null);
    try {
      const older = await Promise.all(monthsBack(shiftMonth(thisMonth, -monthCount), PAGE_MONTHS).map(fetchMonth));
      setCelebrations((current) => [...current, ...older.flatMap(celebrationsOf)]);
      setMonthCount((count) => count + PAGE_MONTHS);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  }

  async function remove(item: EventAnnouncement) {
    const ok = await confirm({ title: "Delete this post?", description: `“${item.title}” will be removed for everyone.`, confirmLabel: "Delete", destructive: true });
    if (!ok) return;
    setDeletingId(item.id);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/events/${item.id}`, { method: "DELETE" });
      await refresh();
      setNotice("Post deleted.");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDeletingId(null);
    }
  }

  const today = todayIso();
  const hasOlder = monthCount < MAX_MONTHS;
  const sinceMonth = shiftMonth(thisMonth, 1 - monthCount);
  const posts = useMemo(
    () =>
      buildEventFeed({
        celebrations,
        announcements: latest?.announcements ?? [],
        today,
        sinceMonth: hasOlder ? sinceMonth : null,
        timeZone: displayTimeZone(),
      }),
    [celebrations, latest, today, hasOlder, sinceMonth],
  );

  return (
    <div className="mx-auto max-w-xl">
      {confirmDialog}
      <PageHeader
        title="Events"
        actions={
          latest?.canPost && (
            <Button variant="ghost" size="sm" onClick={() => setManagingTags(true)}>
              <Tags className="size-4" /> Manage tags
            </Button>
          )
        }
      />

      <div className="space-y-4">
        {notice && <Alert kind="success">{notice}</Alert>}
        {error && <Alert>{error}</Alert>}

        {!latest ? (
          error ? (
            <Button
              variant="secondary"
              onClick={() => {
                setError(null);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          ) : (
            <Spinner />
          )
        ) : (
          <>
            {latest.canPost &&
              (composing ? (
                <Card>
                  <PostForm
                    tags={latest.tags}
                    onCancel={() => setComposing(false)}
                    onSaved={async () => {
                      setComposing(false);
                      setError(null);
                      setNotice("Posted.");
                      await refresh().catch((err) => setError(errorMessage(err)));
                    }}
                  />
                </Card>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    setComposing(true);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl bg-card px-5 py-4 text-left text-sm text-muted-foreground ring-1 ring-foreground/10 transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <PenLine className="size-4 shrink-0" />
                  Share an update with everyone
                </button>
              ))}

            {posts.length === 0 ? (
              <EmptyState hint="Birthdays, work anniversaries and company updates appear here on the day.">No posts yet</EmptyState>
            ) : (
              <ul className="space-y-4">
                {posts.map((post) => (
                  <li key={post.key}>
                    {post.kind !== "announcement" ? (
                      <CelebrationPost celebration={post.celebration} today={today} tags={latest.tags} />
                    ) : editingId === post.announcement.id ? (
                      <Card>
                        <PostForm
                          tags={latest.tags}
                          editing={post.announcement}
                          onCancel={() => setEditingId(null)}
                          onSaved={async () => {
                            setEditingId(null);
                            setError(null);
                            setNotice("Post updated.");
                            await refresh().catch((err) => setError(errorMessage(err)));
                          }}
                        />
                      </Card>
                    ) : (
                      <AnnouncementPost
                        announcement={post.announcement}
                        day={post.day}
                        today={today}
                        canManage={latest.canPost}
                        busy={deletingId !== null}
                        onEdit={() => {
                          setNotice(null);
                          setEditingId(post.announcement.id);
                        }}
                        onDelete={() => void remove(post.announcement)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-col items-center gap-2 py-2 text-center">
              {hasOlder && (
                <Button variant="secondary" onClick={() => void loadOlder()} disabled={loadingOlder}>
                  {loadingOlder ? "Loading…" : "Show earlier posts"}
                </Button>
              )}
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {hasOlder ? `Showing posts since ${monthTitle(sinceMonth)}` : "That's everything from the past year"}
              </p>
            </div>

            <TagDialog open={managingTags} onOpenChange={setManagingTags} tags={latest.tags} onChanged={refresh} />
          </>
        )}
      </div>
    </div>
  );
}
