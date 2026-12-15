import { NextResponse } from "next/server";
import { dbUnscoped } from "@/lib/db";
import { route, readJson, notFound } from "@/lib/authz";
import { requirePlatformAdminApi } from "@/lib/platform-auth";
import { subscriptionActionSchema } from "@/lib/validators";
import { applySubscriptionAction, getSubscriptionFor, serializeSubscription } from "@/lib/subscription";

type Ctx = { params: Promise<{ organizationId: string }> };

async function requireOrganization(organizationId: string) {
  const org = await dbUnscoped.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true } });
  if (!org) throw notFound("Organization");
  return org;
}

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
  const sub = await applySubscriptionAction({ organizationId, ...body, actor: admin });
  return NextResponse.json({ subscription: serializeSubscription(sub) });
});
