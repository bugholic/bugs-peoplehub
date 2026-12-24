"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { ACTIVITY_CATEGORIES, ACTIVITY_SOURCES, SOURCE_LABEL, categoryLabel, type ActivityItem } from "@/lib/activity-catalog";
import { formatDate, formatTime, todayIso } from "@/lib/dates";
import { Alert, Button, EmptyState, Field, Input, Select, Spinner, Table } from "@/components/ui";
import { Badge } from "@/components/ui/badge";
import { TableCell, TableRow } from "@/components/ui/table";

type Page = { items: ActivityItem[]; nextCursor: string | null };
type Person = { id: string; name: string; empCode: string };

const NO_FILTERS = { q: "", category: "", source: "", employeeId: "", from: "", to: "" };
type Filters = typeof NO_FILTERS;

function activityUrl(filters: Filters, cursor?: string) {
  const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v.trim() !== ""));
  if (cursor) params.set("cursor", cursor);
  return `/api/activity?${params}`;
}

export function ActivityList() {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [people, setPeople] = useState<Person[]>([]);
  // `key` = the filters these rows belong to, so rows for older filters read as loading.
  const [result, setResult] = useState<(Page & { key: string }) | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const key = activityUrl(filters);
  const page = result?.key === key ? result : null;
  const error = failure?.key === key ? failure.message : null;
  const filtered = Object.values(filters).some((v) => v.trim() !== "");

  useEffect(() => {
    apiFetch<{ managers: Person[] }>("/api/lookups")
      .then((r) => setPeople(r.managers))
      .catch(() => {}); // only the person filter needs it
  }, []);

  useEffect(() => {
    let stale = false;
    // Debounced for typing in the search box.
    const timer = setTimeout(() => {
      apiFetch<Page>(key, { cache: "no-store" })
        .then((r) => {
          if (stale) return;
          setFailure(null);
          setResult({ ...r, key });
        })
        .catch((e) => !stale && setFailure({ key, message: errorMessage(e) }));
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [key]);

  async function loadMore() {
    if (!page?.nextCursor) return;
    setLoadingMore(true);
    try {
      const next = await apiFetch<Page>(activityUrl(filters, page.nextCursor), { cache: "no-store" });
      // Dropped if the filters changed meanwhile.
      setResult((cur) => (cur?.key === key ? { key, items: [...cur.items, ...next.items], nextCursor: next.nextCursor } : cur));
      setFailure(null);
    } catch (e) {
      setFailure({ key, message: errorMessage(e) });
    } finally {
      setLoadingMore(false);
    }
  }

  const set = (field: keyof Filters) => (e: { target: { value: string } }) => setFilters((f) => ({ ...f, [field]: e.target.value }));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Search">
          <Input type="search" maxLength={100} placeholder="Name or activity" value={filters.q} onChange={set("q")} />
        </Field>
        <Field label="Category">
          <Select value={filters.category} onChange={set("category")}>
            <option value="">All categories</option>
            {ACTIVITY_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Person">
          <Select value={filters.employeeId} onChange={set("employeeId")}>
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.empCode})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Done through">
          <Select value={filters.source} onChange={set("source")}>
            <option value="">Anything</option>
            {ACTIVITY_SOURCES.map((s) => (
              <option key={s} value={s}>
                {SOURCE_LABEL[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From">
          <Input type="date" max={filters.to || todayIso()} value={filters.from} onChange={set("from")} />
        </Field>
        <Field label="To">
          <Input type="date" min={filters.from || undefined} max={todayIso()} value={filters.to} onChange={set("to")} />
        </Field>
      </div>
      {filtered && (
        <Button type="button" variant="secondary" onClick={() => setFilters(NO_FILTERS)}>
          Clear filters
        </Button>
      )}

      {error && <Alert>{error}</Alert>}
      {!page ? (
        !error && <Spinner />
      ) : page.items.length === 0 ? (
        <EmptyState hint={filtered ? "Try other filters." : "Actions are recorded from the day this log was added."}>No activity found</EmptyState>
      ) : (
        <>
          <Table head={["When", "Who", "Activity", "Category"]} minWidth={760}>
            {page.items.map((item) => (
              <Row key={item.id} item={item} open={open === item.id} onToggle={() => setOpen(open === item.id ? null : item.id)} />
            ))}
          </Table>
          {page.nextCursor && (
            <div className="flex justify-center">
              <Button type="button" variant="secondary" disabled={loadingMore} onClick={loadMore}>
                {loadingMore ? "Loading…" : "Load more"}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Row({ item, open, onToggle }: { item: ActivityItem; open: boolean; onToggle: () => void }) {
  const at = new Date(item.createdAt);
  const detailsId = `activity-${item.id}`;
  return (
    <Fragment>
      <TableRow>
        <TableCell className="px-5 py-3 whitespace-nowrap">
          <time dateTime={item.createdAt}>
            {formatDate(todayIso(at))}
            <span className="block text-xs text-muted-foreground">{formatTime(at)}</span>
          </time>
        </TableCell>
        <TableCell className="px-5 py-3">
          {item.actor.id ? (
            <Link href={`/employees/${item.actor.id}`} className="font-medium hover:underline">
              {item.actor.name}
            </Link>
          ) : (
            <span className="font-medium">{item.actor.name}</span>
          )}
          {item.source === "AI_ASSISTANT" && <span className="block text-xs text-muted-foreground">via {SOURCE_LABEL.AI_ASSISTANT}</span>}
        </TableCell>
        <TableCell className="px-5 py-3 whitespace-normal">
          {item.summary}
          {item.changes.length > 0 && (
            <button type="button" aria-expanded={open} aria-controls={detailsId} onClick={onToggle} className="ml-2 text-xs font-medium text-primary hover:underline">
              {open ? "Hide changes" : "Show changes"}
            </button>
          )}
        </TableCell>
        <TableCell className="px-5 py-3">
          <Badge variant="outline">{categoryLabel(item.action)}</Badge>
        </TableCell>
      </TableRow>
      {open && (
        <TableRow id={detailsId} className="bg-muted/30">
          <TableCell colSpan={4} className="px-5 py-3 whitespace-normal">
            <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[max-content_1fr]">
              {item.changes.map((c) => (
                <Fragment key={c.field}>
                  <dt className="text-muted-foreground">{c.field}</dt>
                  <dd className="min-w-0 break-words">
                    {c.from !== null && <span className="text-muted-foreground line-through">{c.from}</span>}
                    {c.from !== null && " "}
                    {c.to ?? <span className="text-muted-foreground">(removed)</span>}
                  </dd>
                </Fragment>
              ))}
            </dl>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
}
