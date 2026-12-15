import { dbUnscoped } from "./db";
import { ApiError, badRequest, notFound } from "./errors";
import { sanitizeModules, type ModuleKey, type PlanAccess, type SubscriptionStatus } from "./plans";

/** A subscription row with its plan, as returned by the queries here. */
export type SubscriptionWithPlan = {
  id: string;
  organizationId: string;
  planId: string;
  status: SubscriptionStatus;
  startsAt: Date;
  expiresAt: Date | null;
  activatedAt: Date | null;
  deactivatedAt: Date | null;
  paymentReference: string | null;
  notes: string | null;
  plan: {
    id: string;
    slug: string;
    name: string;
    price: unknown;
    currency: string;
    durationDays: number;
    modules: string[];
    maxEmployees: number | null;
    active: boolean;
  };
};

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";
const now = () => new Date();

/** Resolve a stored subscription into the access snapshot attached to a Session. */
export function toPlanAccess(sub: SubscriptionWithPlan): PlanAccess {
  const active = sub.status === "ACTIVE" && (!sub.expiresAt || sub.expiresAt.getTime() > Date.now());
  return {
    planId: sub.plan.id,
    planName: sub.plan.name,
    status: sub.status,
    active,
    modules: sanitizeModules(sub.plan.modules),
    maxEmployees: sub.plan.maxEmployees,
    expiresAt: sub.expiresAt ? sub.expiresAt.toISOString() : null,
  };
}

/**
 * The organization's subscription, creating a trial on first sight. Every org that reaches the
 * app (via ensureOrganization or a session) gets one, so the paywall fails open for new tenants
 * and closed only when a platform admin deactivates or an expiry passes.
 */
export async function getSubscriptionFor(organizationId: string): Promise<SubscriptionWithPlan> {
  const existing = await dbUnscoped.subscription.findUnique({ where: { organizationId }, include: { plan: true } });
  if (existing) return existing as SubscriptionWithPlan;
  return ensureTrialSubscription(organizationId);
}

export async function ensureTrialSubscription(organizationId: string): Promise<SubscriptionWithPlan> {
  const existing = await dbUnscoped.subscription.findUnique({ where: { organizationId }, include: { plan: true } });
  if (existing) return existing as SubscriptionWithPlan;

  const plan =
    (await dbUnscoped.plan.findUnique({ where: { slug: "trial" } })) ??
    (await dbUnscoped.plan.findFirst({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }));
  if (!plan) throw new ApiError(500, "NO_PLANS", "No subscription plans are configured");

  const start = now();
  const expiresAt = new Date(start.getTime() + plan.durationDays * 24 * 60 * 60 * 1000);
  try {
    const created = await dbUnscoped.subscription.create({
      data: { organizationId, planId: plan.id, status: "ACTIVE", startsAt: start, expiresAt, activatedAt: start },
      include: { plan: true },
    });
    return created as SubscriptionWithPlan;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    return (await dbUnscoped.subscription.findUniqueOrThrow({ where: { organizationId }, include: { plan: true } })) as SubscriptionWithPlan;
  }
}

export async function getPlanAccess(organizationId: string): Promise<PlanAccess> {
  return toPlanAccess(await getSubscriptionFor(organizationId));
}

/**
 * Refuses to add employees beyond the plan's cap. `adding` is how many new active records the
 * operation would create (1 for a single create). Unlimited plans short-circuit.
 */
export async function assertWithinEmployeeLimit(organizationId: string, adding = 1): Promise<void> {
  const access = await getPlanAccess(organizationId);
  if (access.maxEmployees == null) return;
  const active = await dbUnscoped.employee.count({ where: { organizationId, status: "ACTIVE" } });
  if (active + adding > access.maxEmployees) {
    throw new ApiError(
      403,
      "PLAN_LIMIT_REACHED",
      `Your ${access.planName} plan allows ${access.maxEmployees} active employee${access.maxEmployees === 1 ? "" : "s"}. Deactivate someone or ask the platform admin to upgrade the plan.`,
    );
  }
}

export type SubscriptionAction =
  | "activate"
  | "renew"
  | "extend"
  | "change_plan"
  | "deactivate"
  | "reactivate";

export type ApplySubscriptionInput = {
  organizationId: string;
  action: SubscriptionAction;
  planId?: string | null;
  days?: number | null;
  expiresAt?: string | null;
  amount?: number | null;
  paymentReference?: string | null;
  notes?: string | null;
  actor: { id: string; email: string };
};

const DAY = 24 * 60 * 60 * 1000;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const later = (a: Date, b: Date) => (a.getTime() >= b.getTime() ? a : b);

function parseDate(value: string | null | undefined, field: string): Date | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw badRequest(`${field} must be a valid date`);
  return d;
}

/**
 * Applies one subscription change and appends an audit event in the same transaction.
 * `renew` and `extend` both push the expiry out; `renew` uses the plan's duration, `extend`
 * adds an explicit number of days (or sets an explicit date).
 */
export async function applySubscriptionAction(input: ApplySubscriptionInput): Promise<SubscriptionWithPlan> {
  const current = await getSubscriptionFor(input.organizationId);
  const before = { planId: current.planId, expiresAt: current.expiresAt };
  const start = now();

  const explicitExpiry = parseDate(input.expiresAt, "expiresAt");
  let plan = current.plan;
  if (input.planId && input.planId !== current.planId) {
    const found = await dbUnscoped.plan.findUnique({ where: { id: input.planId } });
    if (!found) throw notFound("Plan");
    plan = found as typeof current.plan;
  }

  let status: SubscriptionStatus = current.status;
  let expiresAt: Date | null = current.expiresAt;
  let eventType: "ACTIVATED" | "RENEWED" | "EXTENDED" | "PLAN_CHANGED" | "DEACTIVATED" | "REACTIVATED" = "ACTIVATED";
  const data: { activatedAt?: Date; deactivatedAt?: Date | null } = {};

  switch (input.action) {
    case "activate": {
      status = "ACTIVE";
      expiresAt = explicitExpiry ?? addDays(start, plan.durationDays);
      data.activatedAt = start;
      data.deactivatedAt = null;
      eventType = current.status === "DEACTIVATED" ? "REACTIVATED" : "ACTIVATED";
      break;
    }
    case "renew": {
      if (explicitExpiry) expiresAt = explicitExpiry;
      else expiresAt = addDays(later(start, current.expiresAt ?? start), plan.durationDays);
      status = "ACTIVE";
      data.activatedAt = start;
      data.deactivatedAt = null;
      eventType = "RENEWED";
      break;
    }
    case "extend": {
      if (explicitExpiry) {
        expiresAt = explicitExpiry;
      } else {
        const days = input.days ?? 0;
        if (!Number.isInteger(days) || days < 1 || days > 3650) throw badRequest("days must be a whole number between 1 and 3650");
        expiresAt = addDays(later(start, current.expiresAt ?? start), days);
      }
      status = "ACTIVE";
      data.activatedAt = start;
      data.deactivatedAt = null;
      eventType = "EXTENDED";
      break;
    }
    case "change_plan": {
      if (!input.planId) throw badRequest("planId is required to change plan");
      if (input.planId === current.planId) throw badRequest("The organization is already on that plan");
      eventType = "PLAN_CHANGED";
      break;
    }
    case "deactivate": {
      status = "DEACTIVATED";
      data.deactivatedAt = start;
      eventType = "DEACTIVATED";
      break;
    }
    case "reactivate": {
      status = "ACTIVE";
      // If the term already lapsed, reactivating gives a fresh term rather than instantly-expired access.
      if (!expiresAt || expiresAt.getTime() <= start.getTime()) expiresAt = addDays(start, plan.durationDays);
      data.activatedAt = start;
      data.deactivatedAt = null;
      eventType = "REACTIVATED";
      break;
    }
    default:
      throw badRequest("Unknown subscription action");
  }

  const updated = await dbUnscoped.$transaction(async (tx) => {
    const sub = await tx.subscription.update({
      where: { organizationId: input.organizationId },
      data: {
        planId: plan.id,
        status,
        expiresAt,
        ...data,
        ...(input.paymentReference !== undefined ? { paymentReference: input.paymentReference } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
      include: { plan: true },
    });
    await tx.subscriptionEvent.create({
      data: {
        subscriptionId: sub.id,
        organizationId: input.organizationId,
        type: eventType,
        fromPlanId: before.planId,
        toPlanId: plan.id,
        fromExpiresAt: before.expiresAt,
        toExpiresAt: expiresAt,
        amount: input.amount ?? undefined,
        currency: input.amount != null ? plan.currency : undefined,
        paymentReference: input.paymentReference ?? undefined,
        notes: input.notes ?? undefined,
        actorId: input.actor.id,
        actorEmail: input.actor.email,
      },
    });
    return sub;
  });

  return updated as SubscriptionWithPlan;
}

/** Shape for the platform API/UI; Decimal and Date fields are made JSON-friendly. */
export function serializeSubscription(sub: SubscriptionWithPlan) {
  const access = toPlanAccess(sub);
  return {
    id: sub.id,
    organizationId: sub.organizationId,
    planId: sub.planId,
    planName: sub.plan.name,
    planSlug: sub.plan.slug,
    price: String(sub.plan.price),
    currency: sub.plan.currency,
    durationDays: sub.plan.durationDays,
    status: sub.status,
    active: access.active,
    startsAt: sub.startsAt.toISOString(),
    expiresAt: sub.expiresAt ? sub.expiresAt.toISOString() : null,
    activatedAt: sub.activatedAt ? sub.activatedAt.toISOString() : null,
    deactivatedAt: sub.deactivatedAt ? sub.deactivatedAt.toISOString() : null,
    paymentReference: sub.paymentReference,
    notes: sub.notes,
    modules: access.modules as ModuleKey[],
    maxEmployees: access.maxEmployees,
  };
}
