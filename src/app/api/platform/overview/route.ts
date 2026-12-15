import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { dbUnscoped } from "@/lib/db";
import { route } from "@/lib/authz";
import { requirePlatformAdminApi } from "@/lib/platform-auth";
import { ensureTrialSubscription, serializeSubscription, type SubscriptionWithPlan } from "@/lib/subscription";
import { orgPrefix } from "@/lib/emp-code";
import { sanitizeModules } from "@/lib/plans";

const DAY = 24 * 60 * 60 * 1000;

/**
 * Makes sure every Clerk organization exists locally and has a subscription, so the console
 * lists tenants that have never opened the app yet. Failures (Clerk unavailable) are non-fatal:
 * the console still renders the local organizations.
 */
async function syncOrganizations() {
  try {
    const clerk = await clerkClient();
    const ids: string[] = [];
    let offset = 0;
    for (let page = 0; page < 20; page++) {
      const { data, totalCount } = await clerk.organizations.getOrganizationList({ limit: 100, offset });
      for (const org of data) {
        ids.push(org.id);
        await dbUnscoped.organization.upsert({
          where: { id: org.id },
          update: { name: org.name },
          create: { id: org.id, name: org.name, empPrefix: orgPrefix(org.name) },
        });
      }
      offset += data.length;
      if (!data.length || offset >= totalCount) break;
    }
    const existing = await dbUnscoped.subscription.findMany({
      where: { organizationId: { in: ids } },
      select: { organizationId: true },
    });
    const have = new Set(existing.map((s) => s.organizationId));
    await Promise.all(ids.filter((id) => !have.has(id)).map((id) => ensureTrialSubscription(id)));
  } catch (e) {
    console.warn("Platform console: could not sync organizations from Clerk", e);
  }
}

/** Everything the platform console needs: tenant list with subscriptions, plans and headline stats. */
export const GET = route(async () => {
  await requirePlatformAdminApi();
  await syncOrganizations();

  const [orgs, plans, subs, counts] = await Promise.all([
    dbUnscoped.organization.findMany({ orderBy: { createdAt: "desc" } }),
    dbUnscoped.plan.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { _count: { select: { subscriptions: true } } },
    }),
    dbUnscoped.subscription.findMany({ include: { plan: true } }),
    dbUnscoped.employee.groupBy({ by: ["organizationId"], where: { status: "ACTIVE" }, _count: { _all: true } }),
  ]);

  const subByOrg = new Map(subs.map((s) => [s.organizationId, s as SubscriptionWithPlan]));
  const countByOrg = new Map(counts.map((c) => [c.organizationId, c._count._all]));

  const organizations = orgs.map((org) => {
    const sub = subByOrg.get(org.id);
    return {
      id: org.id,
      name: org.name,
      createdAt: org.createdAt.toISOString(),
      activeEmployees: countByOrg.get(org.id) ?? 0,
      subscription: sub ? serializeSubscription(sub) : null,
    };
  });

  const now = Date.now();
  const weekAhead = now + 7 * DAY;
  const stats = {
    organizations: organizations.length,
    active: organizations.filter((o) => o.subscription?.active).length,
    deactivated: organizations.filter((o) => o.subscription?.status === "DEACTIVATED").length,
    expired: organizations.filter((o) => o.subscription && o.subscription.status === "ACTIVE" && !o.subscription.active).length,
    trial: organizations.filter((o) => o.subscription?.planSlug === "trial").length,
    expiringSoon: organizations.filter((o) => {
      if (!o.subscription?.active || !o.subscription.expiresAt) return false;
      const t = new Date(o.subscription.expiresAt).getTime();
      return t > now && t <= weekAhead;
    }).length,
    // Monthly-equivalent revenue of paid, active subscriptions.
    mrr: Math.round(
      organizations.reduce((sum, o) => {
        const s = o.subscription;
        if (!s?.active || s.planSlug === "trial") return sum;
        return sum + Number(s.price) * (30 / Math.max(1, s.durationDays));
      }, 0),
    ),
  };

  return NextResponse.json({
    stats,
    plans: plans.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      price: String(p.price),
      currency: p.currency,
      durationDays: p.durationDays,
      modules: sanitizeModules(p.modules),
      maxEmployees: p.maxEmployees,
      active: p.active,
      sortOrder: p.sortOrder,
      subscriptionCount: p._count.subscriptions,
    })),
    organizations,
  });
});
