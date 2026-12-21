export type ApiErrorBody = {
  error: { code: string; message: string; details?: { path: string; message: string }[] };
};

export class ApiClientError extends Error {
  code: string;
  details?: { path: string; message: string }[];
  constructor(body: ApiErrorBody) {
    super(body.error.message);
    this.code = body.error.code;
    this.details = body.error.details;
  }
}

// --- Client-side GET cache -------------------------------------------------
// Module-level (per browser tab, survives App Router soft navigations, reset on
// full reload). GETs are TTL-cached and de-duplicated while in flight; any
// non-GET through apiFetch (or an explicit invalidateApiCache()) drops everything,
// so a write is never followed by a stale read. Entries are scoped to
// userId+organizationId via setApiCacheScope() so switching org / user can't
// surface another tenant's data.

type Entry = { data: unknown; expires: number };
const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
let scope: string | null = null;
let generation = 0; // bumped on invalidate so responses that started before a write aren't stored

const MIN = 60_000;
// Slow-changing reference data gets a long TTL; everything else a short one.
const TTL_RULES: [RegExp, number][] = [
  [/^\/api\/(lookups|departments|designations|locations|leave\/types|holidays|policies)(\?|$)/, 5 * MIN],
  [/^\/api\/me(\?|$)/, MIN],
];
const DEFAULT_TTL = 15_000;
const ttlFor = (url: string) => TTL_RULES.find(([re]) => re.test(url))?.[1] ?? DEFAULT_TTL;

// Stale-while-revalidate: a write (or another tab's write) only marks entries stale (expires = 0), it doesn't
// delete them. apiFetch still refetches stale entries, but peekApiCache() can hand a page the last-known data
// synchronously on mount so navigating between pages never flashes a spinner. Only a scope change (other
// user/org) hard-clears, so stale data can never cross tenants.
function dropCache(hard = false) {
  generation++;
  if (hard) {
    store.clear();
    snapshots.clear();
  } else {
    for (const e of store.values()) e.expires = 0;
  }
  inflight.clear();
}

// Per-tab page snapshots for pages that derive state from several requests (e.g. the dashboard). Survive
// unmount/remount across soft navigations, cleared only when the user/org scope changes.
const snapshots = new Map<string, unknown>();
export const getSnapshot = <T>(key: string) => snapshots.get(key) as T | undefined;
export const setSnapshot = (key: string, value: unknown) => void snapshots.set(key, value);

/** Last-known response for a GET url (fresh or stale), synchronously; undefined if never fetched in this scope. */
export function peekApiCache<T = unknown>(url: string): T | undefined {
  return store.get(url)?.data as T | undefined;
}

// The cache is per tab, so a write in one tab (e.g. assigning a reporting manager) used to leave
// other open tabs serving the old /api/me etc. until their TTL ran out and they happened to refetch.
// Writes now tell every other tab of this origin to drop theirs too.
const peers = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("api-cache") : null;
peers?.addEventListener("message", (e) => {
  if (e.data === "invalidate") dropCache();
});

export function invalidateApiCache(hard = false) {
  dropCache(hard);
  peers?.postMessage("invalidate");
}

/** Call with `${userId}:${organizationId}`; clears the cache when it changes. */
export function setApiCacheScope(next: string) {
  if (scope !== next) {
    scope = next;
    invalidateApiCache(true);
  }
}

export async function apiFetch<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();

  if (method !== "GET") {
    invalidateApiCache(); // drop in-flight reads that could land stale
    try {
      return await request<T>(url, init);
    } finally {
      invalidateApiCache(); // and anything cached while the write was running
    }
  }

  // Opt out per call with `{ cache: "no-store" }`, e.g. a manual refresh; the fresh result repopulates the cache.
  if (init?.cache === "no-store") {
    const gen = generation;
    const fresh = await request<T>(url, init);
    if (gen === generation) store.set(url, { data: fresh, expires: Date.now() + ttlFor(url) });
    return fresh;
  }

  const hit = store.get(url);
  if (hit && hit.expires > Date.now()) return hit.data as T;
  const pending = inflight.get(url);
  if (pending) return pending as Promise<T>;

  const gen = generation;
  const p: Promise<T> = request<T>(url, init)
    .then((data) => {
      if (gen === generation) store.set(url, { data, expires: Date.now() + ttlFor(url) });
      return data;
    })
    .finally(() => {
      if (inflight.get(url) === p) inflight.delete(url);
    });
  inflight.set(url, p);
  return p;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const contentType = res.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");
  const body = isJson ? await res.json().catch(() => null) : await res.text();

  if (!res.ok) {
    if (isJson && body?.error) throw new ApiClientError(body as ApiErrorBody);
    throw new Error(typeof body === "string" && body ? body : `Request failed (${res.status})`);
  }
  return body as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}
