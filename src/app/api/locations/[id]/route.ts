import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission, route, readJson, notFound } from "@/lib/authz";
import { locationUpdateSchema } from "@/lib/validators";
import { assertGeofencePair, assertUniqueLocationName, serializeLocation } from "@/lib/locations";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  await requirePermission("attendance.manage_locations");
  const { id } = await params;
  const body = locationUpdateSchema.parse(await readJson(req));
  assertGeofencePair(body);
  const existing = await db.location.findUnique({ where: { id } });
  if (!existing) throw notFound("Location");
  if (body.name && body.name !== existing.name) await assertUniqueLocationName(body.name);
  const location = await db.location.update({ where: { id }, data: body });
  return NextResponse.json(serializeLocation(location));
});

/** Employees based here fall back to the organization's time zone and week-off; holidays scoped to it go with it. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  await requirePermission("attendance.manage_locations");
  const { id } = await params;
  const existing = await db.location.findUnique({ where: { id } });
  if (!existing) throw notFound("Location");
  await db.employee.updateMany({ where: { locationId: id }, data: { locationId: null } });
  await db.location.delete({ where: { id } });
  return NextResponse.json({ ok: true });
});
