import { NextResponse } from "next/server";
import { dbUnscoped } from "@/lib/db";
import { route, readJson, conflict, notFound } from "@/lib/authz";
import { requirePlatformAdminApi } from "@/lib/platform-auth";
import { planUpdateSchema } from "@/lib/validators";
import { sanitizeModules } from "@/lib/plans";

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, ctx) => {
  await requirePlatformAdminApi();
  const { id } = await ctx.params;
  const body = planUpdateSchema.parse(await readJson(req));

  const existing = await dbUnscoped.plan.findUnique({ where: { id } });
  if (!existing) throw notFound("Plan");

  try {
    const plan = await dbUnscoped.plan.update({
      where: { id },
      data: {
        ...(body.slug !== undefined ? { slug: body.slug } : {}),
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description || null } : {}),
        ...(body.price !== undefined ? { price: body.price } : {}),
        ...(body.currency !== undefined ? { currency: body.currency } : {}),
        ...(body.durationDays !== undefined ? { durationDays: body.durationDays } : {}),
        ...(body.modules !== undefined ? { modules: sanitizeModules(body.modules) } : {}),
        ...(body.maxEmployees !== undefined ? { maxEmployees: body.maxEmployees ?? null } : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
      },
    });
    return NextResponse.json({ id: plan.id });
  } catch (e) {
    if (isUniqueViolation(e)) throw conflict("A plan with this slug already exists", "PLAN_SLUG_TAKEN");
    throw e;
  }
});

export const DELETE = route<Ctx>(async (_req, ctx) => {
  await requirePlatformAdminApi();
  const { id } = await ctx.params;
  const plan = await dbUnscoped.plan.findUnique({ where: { id }, include: { _count: { select: { subscriptions: true } } } });
  if (!plan) throw notFound("Plan");
  if (plan.slug === "trial") throw conflict("The trial plan can't be deleted", "TRIAL_PLAN");
  if (plan.active) throw conflict("Deactivate this plan before deleting it", "PLAN_ACTIVE");
  if (plan._count.subscriptions > 0) {
    throw conflict("This plan is in use. Deactivate it instead of deleting.", "PLAN_IN_USE");
  }
  await dbUnscoped.plan.delete({ where: { id } });
  return NextResponse.json({ ok: true });
});
