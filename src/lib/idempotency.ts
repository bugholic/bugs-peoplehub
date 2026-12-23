import { NextResponse } from "next/server";
import { db } from "./db";
import { ApiError } from "./errors";
import { getRequestIdentity } from "./request-auth";

/** How long a stored response can be replayed. The mobile outbox gives up long before this. */
export const IDEMPOTENCY_TTL_DAYS = 7;
/** A claim with no response after this long belongs to a request that died (crash, timeout): let a retry take it. */
const ABANDONED_AFTER_MS = 60_000;
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

/**
 * Runs a mutating handler at most once per `Idempotency-Key` (per organization + user).
 *
 * - First request: claims the key, runs `run()`, stores a 2xx/3xx response for replay.
 * - Retry after success: returns the stored response with `Idempotent-Replayed: true`, nothing runs again.
 * - Retry while the first is still running: 409 `IDEMPOTENCY_IN_PROGRESS` (clients treat it as transient).
 * - Same key on another method/path: 422 `IDEMPOTENCY_KEY_REUSED`.
 * - `run()` throws or returns 5xx: the claim is released so a retry runs the handler again. A 4xx is thrown
 *   as an ApiError by handlers, so it is never stored either: a retry re-validates against current data.
 *
 * Requests without a signed-in org (auth fails later in the handler) are passed straight through.
 */
export async function idempotent(req: Request, key: string, run: () => Promise<Response>): Promise<Response> {
  if (!KEY_PATTERN.test(key)) {
    throw new ApiError(400, "INVALID_IDEMPOTENCY_KEY", "Idempotency-Key must be 8-128 characters of [A-Za-z0-9._:-]");
  }
  const identity = await getRequestIdentity();
  if (!identity?.organizationId) return run();
  const { userId } = identity;

  const method = req.method.toUpperCase();
  const path = new URL(req.url).pathname;

  const claim = await claimKey(userId, key, method, path);
  if (claim.replay) return claim.replay;

  let res: Response;
  try {
    res = await run();
  } catch (err) {
    await release(claim.id);
    throw err;
  }
  if (res.status >= 400) {
    await release(claim.id);
    return res;
  }
  try {
    await db.idempotentRequest.update({
      where: { id: claim.id },
      data: {
        status: res.status,
        body: await res.clone().text(),
        contentType: res.headers.get("content-type"),
        completedAt: new Date(),
      },
    });
  } catch (err) {
    // The write itself succeeded; losing the ledger row only weakens dedupe for this one key.
    console.error("idempotency: failed to store response", err);
  }
  return res;
}

async function claimKey(
  userId: string,
  key: string,
  method: string,
  path: string,
  retried = false,
): Promise<{ id: string; replay?: undefined } | { id?: undefined; replay: Response }> {
  try {
    const row = await db.idempotentRequest.create({ data: { userId, key, method, path }, select: { id: true } });
    return { id: row.id };
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
  }

  const existing = await db.idempotentRequest.findFirst({ where: { userId, key } });
  if (!existing) {
    // Released between our insert and read: claim again once.
    if (retried) throw new ApiError(409, "IDEMPOTENCY_IN_PROGRESS", "This request is already being processed");
    return claimKey(userId, key, method, path, true);
  }
  if (existing.method !== method || existing.path !== path) {
    throw new ApiError(422, "IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used for a different request");
  }
  if (existing.status === null) {
    const abandoned = Date.now() - existing.createdAt.getTime() > ABANDONED_AFTER_MS;
    if (abandoned && !retried) {
      await db.idempotentRequest.deleteMany({ where: { id: existing.id, status: null } });
      return claimKey(userId, key, method, path, true);
    }
    throw new ApiError(409, "IDEMPOTENCY_IN_PROGRESS", "This request is already being processed");
  }
  return {
    replay: new NextResponse(existing.body ?? null, {
      status: existing.status,
      headers: {
        "content-type": existing.contentType ?? "application/json",
        "idempotent-replayed": "true",
      },
    }),
  };
}

async function release(id: string) {
  await db.idempotentRequest.deleteMany({ where: { id, status: null } }).catch(() => undefined);
}

/** Daily job: drop ledger rows older than the replay window, for the organization bound by the job runner. */
export async function pruneIdempotentRequests(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - IDEMPOTENCY_TTL_DAYS * 24 * 60 * 60 * 1000);
  const { count } = await db.idempotentRequest.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return count;
}
