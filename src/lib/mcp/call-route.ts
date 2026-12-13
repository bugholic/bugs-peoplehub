/**
 * Calls one of the app's own route handlers in-process, as the session bound with runAsSession.
 *
 * MCP tools go through the same handlers the web and mobile apps use instead of reimplementing
 * them, so validation (zod), permission checks, duplicate/conflict rules, tenant scoping and side
 * effects (notifications, approver repair) are identical whichever client made the change.
 */

// Route handlers are typed per route (`route<Ctx>(...)`); the caller supplies the matching params.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteHandler = (req: Request, ctx: any) => Promise<Response>;

export type RouteCall = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  params?: Record<string, string>;
};

export type ApiErrorBody = { code: string; message: string; details?: { path: string; message: string }[] };

export type RouteResult<T = unknown> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: ApiErrorBody };

// Never reaches the network: only the path and query are read by the handlers.
const ORIGIN = "http://mcp.internal";

export async function callRoute<T = unknown>(handler: RouteHandler, call: RouteCall): Promise<RouteResult<T>> {
  const url = new URL(call.path, ORIGIN);
  for (const [k, v] of Object.entries(call.query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const method = call.method ?? (call.body === undefined ? "GET" : "POST");
  const req = new Request(url, {
    method,
    headers: { "content-type": "application/json" },
    body: call.body === undefined || method === "GET" ? undefined : JSON.stringify(call.body),
  });
  const res = await handler(req, { params: Promise.resolve(call.params ?? {}) });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : null;
  if (res.ok) return { ok: true, status: res.status, data: json as T };
  const error = (json as { error?: ApiErrorBody } | null)?.error ?? { code: "HTTP_" + res.status, message: res.statusText || "Request failed" };
  return { ok: false, status: res.status, error };
}

/** "departmentId: Must be ..." lines for a validation error, else the message. */
export function describeError(e: ApiErrorBody): string {
  if (e.details?.length) return `${e.message}: ${e.details.map((d) => (d.path ? `${d.path}: ${d.message}` : d.message)).join("; ")}`;
  return e.message;
}
