import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request memo for Route Handlers.
 *
 * React's `cache()` only memoises while a React render dispatcher is active (Server Components).
 * Next runs Route Handlers outside any render, where `cache()` just calls the function every time
 * — so identity, session resolution and organization settings were re-queried for every call and
 * for every tenant-scoped Prisma operation (`activeOrgId()` in db.ts). `route()` in authz.ts runs
 * every API handler inside `withRequestMemo()`, giving those helpers one shared map per request.
 * Server Components keep relying on the surrounding `cache()` wrapper (no store here -> plain call).
 */
const requestStore = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

export function withRequestMemo<T>(fn: () => Promise<T>): Promise<T> {
  return requestStore.run(new Map(), fn);
}

/** Memoised for the current request when inside `withRequestMemo()`; otherwise just calls `fn`. */
export function memo<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const store = requestStore.getStore();
  if (!store) return fn();
  const hit = store.get(key);
  if (hit) return hit as Promise<T>;
  const pending = fn();
  store.set(key, pending);
  // A failed lookup shouldn't be replayed to later callers in the same request.
  void pending.catch(() => {
    if (store.get(key) === pending) store.delete(key);
  });
  return pending;
}
