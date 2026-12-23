import { NextResponse } from "next/server";
import { dbUnscoped } from "@/lib/db";
import { readJson, requireSession, route } from "@/lib/authz";
import { ensureOrganization } from "@/lib/org";
import { organizationProfileSchema } from "@/lib/validators";

const select = { name: true, empPrefix: true, createdAt: true } as const;

/** Organization identity shown on the Organization management page. */
export const GET = route(async () => {
  const session = await requireSession("ADMIN");
  await ensureOrganization(session.organizationId);
  return NextResponse.json(await dbUnscoped.organization.findUniqueOrThrow({ where: { id: session.organizationId }, select }));
});

/**
 * Renames the organization. Admin only. The employee-code prefix is fixed at creation and is not touched.
 */
export const PATCH = route(async (req) => {
  const session = await requireSession("ADMIN");
  const { name } = organizationProfileSchema.parse(await readJson(req));
  await ensureOrganization(session.organizationId);
  return NextResponse.json(await dbUnscoped.organization.update({ where: { id: session.organizationId }, data: { name }, select }));
});
