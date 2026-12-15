import { NextResponse } from "next/server";
import { dbUnscoped } from "@/lib/db";
import { route, readJson, conflict } from "@/lib/authz";
import { requirePlatformAdminApi } from "@/lib/platform-auth";
import { planSchema } from "@/lib/validators";
import { sanitizeModules } from "@/lib/plans";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

export const GET = route(async () => {
  await requirePlatformAdminApi();
  const plans = await dbUnscoped.plan.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: { _count: { select: { subscriptions: true } } },
  });
  return NextResponse.json({
    items: plans.map((p) => ({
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
  });
});

export const POST = route(async (req) => {
  await requirePlatformAdminApi();
  const body = planSchema.parse(await readJson(req));
  try {
    const plan = await dbUnscoped.plan.create({
      data: {
        slug: body.slug,
        name: body.name,
        description: body.description || null,
        price: body.price,
        currency: body.currency,
        durationDays: body.durationDays,
        modules: sanitizeModules(body.modules),
        maxEmployees: body.maxEmployees ?? null,
        active: body.active,
        sortOrder: body.sortOrder,
      },
    });
    return NextResponse.json({ id: plan.id }, { status: 201 });
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("A plan with this slug already exists", "PLAN_SLUG_TAKEN");
    throw e;
  }
});
