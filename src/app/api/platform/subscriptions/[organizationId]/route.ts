import { NextResponse } from "next/server";
import { diffFields, logPlatformActivity } from "@/lib/activity";
import { dbUnscoped } from "@/lib/db";
import { route, readJson } from "@/lib/authz";
import { requirePlatformAdminApi } from "@/lib/platform-auth";
import { requireOrganization } from "@/lib/platform-organizations";
import { subscriptionActionSchema } from "@/lib/validators";
import { applySubscriptionAction, getSubscriptionFor, serializeSubscription } from "@/lib/subscription";

type Ctx = { params: Promise<{ organizationId: string }> };

export const GET = route<Ctx>(async (_req, ctx) => {
  await requirePlatformAdminApi();
  const { organizationId } = await ctx.params;
  const org = await requireOrganization(organizationId);
  const sub = await getSubscriptionFor(organizationId);
  const events = await dbUnscoped.subscriptionEvent.findMany({
    where: { organizationId, subscriptionId: sub.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return NextResponse.json({
    organization: org,
    subscription: serializeSubscription(sub),
    events: events.map((e) => ({
      id: e.id,
      type: e.type,
      fromPlanId: e.fromPlanId,
      toPlanId: e.toPlanId,
      fromExpiresAt: e.fromExpiresAt ? e.fromExpiresAt.toISOString() : null,
      toExpiresAt: e.toExpiresAt ? e.toExpiresAt.toISOString() : null,
      amount: e.amount != null ? String(e.amount) : null,
      currency: e.currency,
      paymentReference: e.paymentReference,
      notes: e.notes,
      actorEmail: e.actorEmail,
      createdAt: e.createdAt.toISOString(),
    })),
  });
});

export const POST = route<Ctx>(async (req, ctx) => {
  const admin = await requirePlatformAdminApi();
  const { organizationId } = await ctx.params;
  await requireOrganization(organizationId);
  const body = subscriptionActionSchema.parse(await readJson(req));
  const view = (s: Awaited<ReturnType<typeof getSubscriptionFor>>) => ({ plan: s.plan.name, status: s.status === "ACTIVE" ? "Active" : "Deactivated", expiresAt: s.expiresAt });
  const before = view(await getSubscriptionFor(organizationId));
  const sub = await applySubscriptionAction({ organizationId, ...body, actor: admin });
  // Payment details and notes stay in SubscriptionEvent, which only the platform console shows.
  await logPlatformActivity(organizationId, {
    action: "subscription.updated",
    summary: `Updated the organization's subscription (${body.action.replaceAll("_", " ")})`,
    changes: diffFields({ plan: "Plan", status: "Status", expiresAt: "Expires" }, before, view(sub)),
  });
  return NextResponse.json({ subscription: serializeSubscription(sub) });
});
