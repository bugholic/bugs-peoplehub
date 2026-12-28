import { AsyncLocalStorage } from "node:async_hooks";
import { cache } from "react";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { db, runAsOrganization } from "./db";
import { ApiError, badRequest, forbidden, unauthorized } from "./errors";
import { provisionEmployee } from "./provision";
import { getRequestIdentity, type RequestUser } from "./request-auth";
import { roleFromOrgRole, type Role, type Session } from "./session";
import { effectivePermissions, type Permission } from "./permissions";
import { organizationRoleDefaults } from "./access-roles";
import { getPlanAccess } from "./subscription";
import { idempotent } from "./idempotency";
import { memo, withRequestMemo } from "./request-memo";
import { MODULE_LABEL, moduleForApiPath, type ModuleKey } from "./plans";

export { ApiError, badRequest, conflict, forbidden, notFound, unauthorized } from "./errors";

type Resolved =
  | { status: "signed-out" }
  | { status: "no-org" }
  | { status: "no-employee" }
  // The organization's subscription is deactivated or past its expiry.
  | { status: "membership-inactive" }
  // The plan's active-employee cap would be exceeded by provisioning this member.
  | { status: "plan-limit" }
  | { status: "ok"; session: Session };

/**
 * The Session for auth user `userId` in organization `orgId`: links or provisions their
 * Employee record and resolves permissions. The tenant-scoped db must already be bound to
 * `orgId` (it is in a signed-in request; the MCP endpoint binds it with runAsOrganization).
 * Null when the member has no active employee record.
 */
export async function sessionForMember(
  userId: string,
  orgId: string,
  orgRole: string | null | undefined,
  user?: RequestUser | null,
): Promise<Session | null> {
  const linked = await db.employee.findFirst({ where: { clerkUserId: userId }, include: { accessRole: true, designation: { select: { name: true } } } });
  const employee = linked ?? (await provisionEmployee(userId, orgId, user));
  if (!employee || employee.status !== "ACTIVE") return null;

  // A directory record linked just now may already have had a role assigned by an admin.
  const accessRole = linked
    ? linked.accessRole
    : employee.accessRoleId
      ? await db.accessRole.findUnique({ where: { id: employee.accessRoleId } })
      : null;
  const role = roleFromOrgRole(orgRole);
  // Built-in role defaults are only read when they apply: not for admins, nor for anyone with a custom role.
  const [plan, roleDefaults, reports] = await Promise.all([
    getPlanAccess(orgId),
    role !== "ADMIN" && !accessRole ? organizationRoleDefaults(orgId) : undefined,
    role !== "ADMIN" ? db.employee.count({ where: { reportingManagerId: employee.id, status: "ACTIVE" } }) : 0,
  ]);
  // Organization admins can't be narrowed by a custom role, so an org can never lock itself out.
  const permissions = effectivePermissions(role, accessRole?.permissions, roleDefaults, reports > 0);

  return {
    userId,
    organizationId: orgId,
    employeeId: employee.id,
    role,
    name: `${employee.firstName} ${employee.lastName}`.trim(),
    designation:
      linked?.designation?.name ??
      (employee.designationId
        ? (await db.designation.findUnique({ where: { id: employee.designationId }, select: { name: true } }))?.name ?? null
        : null),
    accessRole: role !== "ADMIN" && accessRole ? { id: accessRole.id, name: accessRole.name } : null,
    permissions,
    plan,
  };
}

/**
 * The auth layer proves who the person is and which organization is active (and
 * their org role); our DB holds that organization's Employee record. Memoised per
 * request. The employee lookup is DB-only after the first visit.
 */
const resolve = cache((): Promise<Resolved> =>
  memo("authz-resolve", async () => {
    const identity = await getRequestIdentity();
    if (!identity) return { status: "signed-out" };
    if (!identity.organizationId) return { status: "no-org" };
    let session: Session | null;
    try {
      session = await sessionForMember(identity.userId, identity.organizationId, identity.orgRole, identity.user ?? undefined);
    } catch (err) {
      // Provisioning a brand-new employee may hit the plan's cap; surface it as its own state.
      if (err instanceof ApiError && err.code === "PLAN_LIMIT_REACHED") return { status: "plan-limit" };
      throw err;
    }
    if (!session) return { status: "no-employee" };
    if (!session.plan.active) return { status: "membership-inactive" };
    return { status: "ok", session };
  }),
);

/**
 * A session established by something other than the web session cookie or mobile token, today
 * the MCP endpoint (src/lib/mcp), which verifies an OAuth access token and resolves the
 * organization and employee itself. While bound, getSession()/requireSession() return it and the
 * tenant-scoped db is bound to its organization, so route handlers run unchanged as that person.
 */
const boundSession = new AsyncLocalStorage<Session>();

export function runAsSession<T>(session: Session, fn: () => Promise<T>): Promise<T> {
  return runAsOrganization(session.organizationId, () => boundSession.run(session, async () => await fn()));
}

export async function getSession(): Promise<Session | null> {
  const bound = boundSession.getStore();
  if (bound) return bound;
  const r = await resolve();
  return r.status === "ok" ? r.session : null;
}

/** For pages: /sign-in when signed out, /select-org with no active org, /no-access when deactivated. */
export async function requirePageSession(): Promise<Session> {
  const r = await resolve();
  if (r.status === "signed-out") redirect("/sign-in");
  if (r.status === "no-org") redirect("/select-org");
  if (r.status === "no-employee") redirect("/no-access");
  if (r.status === "membership-inactive") redirect("/membership-inactive");
  if (r.status === "plan-limit") redirect("/membership-inactive?reason=limit");
  return r.session;
}

/** For API handlers: throw 401/403. */
export async function requireSession(...roles: Role[]): Promise<Session> {
  const bound = boundSession.getStore();
  if (bound) {
    if (roles.length && !roles.includes(bound.role)) throw forbidden();
    return bound;
  }
  const r = await resolve();
  if (r.status === "membership-inactive") {
    throw new ApiError(403, "SUBSCRIPTION_INACTIVE", "Your organization's subscription is inactive. Ask the platform administrator to renew it.");
  }
  if (r.status === "plan-limit") {
    throw new ApiError(403, "PLAN_LIMIT_REACHED", "Your organization has reached its plan's employee limit.");
  }
  if (r.status !== "ok") throw unauthorized();
  if (roles.length && !roles.includes(r.session.role)) throw forbidden();
  return r.session;
}

/** For pages: redirect to the dashboard unless the organization's plan includes `module`. */
export async function requirePageModule(module: ModuleKey): Promise<Session> {
  const s = await requirePageSession();
  if (!s.plan.modules.includes(module)) redirect(`/dashboard?unavailable=${module}`);
  return s;
}

/** For pages: redirect to the dashboard unless the user holds at least one of `perms`. */
export async function requirePagePermission(...perms: Permission[]): Promise<Session> {
  const s = await requirePageSession();
  if (!perms.some((p) => can(s, p))) redirect("/dashboard");
  return s;
}

/** For API handlers: 401 when signed out, 403 unless the user holds at least one of `perms`. */
export async function requirePermission(...perms: Permission[]): Promise<Session> {
  const s = await requireSession();
  if (!perms.some((p) => can(s, p))) throw forbidden();
  return s;
}

export const can = (s: Session, p: Permission) => s.permissions.includes(p);

/** Organization admin: the only tier that can manage roles (so nobody can grant themselves more access). */
export const isAdmin = (s: Session) => s.role === "ADMIN";

/** True when `employeeId` reports directly to the session user. */
export async function isDirectManagerOf(s: Session, employeeId: string): Promise<boolean> {
  const e = await db.employee.findUnique({ where: { id: employeeId }, select: { reportingManagerId: true } });
  return e?.reportingManagerId === s.employeeId;
}

export type Module = "leave" | "attendance";

/** Self always; otherwise `<module>.approve_all`, or `<module>.approve_team` for a direct report. */
export async function assertCanViewEmployee(s: Session, employeeId: string, module: Module) {
  if (employeeId === s.employeeId || can(s, `${module}.approve_all`)) return;
  if (module === "attendance" && can(s, "attendance.edit")) return;
  if (can(s, `${module}.approve_team`) && (await isDirectManagerOf(s, employeeId))) return;
  throw forbidden();
}

/**
 * `<module>.approve_all`; or `<module>.approve_team` for the applicant's direct manager or
 * the request's assigned approver (requests assigned before L1-only routing, see
 * src/lib/approvals.ts); never your own request.
 */
export async function assertCanApprove(s: Session, applicantId: string, module: Module, assignedApproverId?: string | null) {
  if (applicantId === s.employeeId) throw forbidden("You can't approve your own request");
  if (can(s, `${module}.approve_all`)) return;
  if (can(s, `${module}.approve_team`)) {
    if (assignedApproverId === s.employeeId) return;
    if (await isDirectManagerOf(s, applicantId)) return;
  }
  throw forbidden("You don't have permission to decide this request");
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wraps a route handler so thrown ApiError / ZodError become JSON error responses. */
export function route<C = unknown>(fn: Handler<C>): Handler<C> {
  return (req, ctx) =>
    withRequestMemo(async () => {
      try {
        // Plan gate: every product API belongs to a module from src/lib/plans.ts. Platform routes
        // are managed outside organizations and are never gated here.
        const pathname = new URL(req.url).pathname;
        if (!pathname.startsWith("/api/platform")) {
          const mod = moduleForApiPath(pathname, req.method);
          if (mod) {
            const session = await getSession();
            if (session && !session.plan.modules.includes(mod)) {
              throw new ApiError(
                403,
                "PLAN_MODULE_DISABLED",
                `${MODULE_LABEL[mod]} isn't included in your organization's plan. Ask the platform administrator to upgrade it.`,
              );
            }
          }
        }
        // Mobile offline sync replays queued writes with their outbox id as Idempotency-Key (src/lib/idempotency.ts).
        const idempotencyKey = req.headers.get("idempotency-key");
        if (idempotencyKey && req.method !== "GET" && req.method !== "HEAD") {
          return await idempotent(req, idempotencyKey, () => fn(req, ctx));
        }
        return await fn(req, ctx);
      } catch (err) {
        if (err instanceof ApiError) {
          return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status });
        }
        if (err instanceof ZodError) {
          return NextResponse.json(
            {
              error: {
                code: "VALIDATION_ERROR",
                message: "Request validation failed",
                details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
              },
            },
            { status: 422 },
          );
        }
        console.error(err);
        return NextResponse.json({ error: { code: "INTERNAL", message: "Something went wrong" } }, { status: 500 });
      }
    });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw badRequest("Body must be valid JSON");
  }
}
