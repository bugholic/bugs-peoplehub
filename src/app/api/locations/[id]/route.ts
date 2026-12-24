import { NextResponse } from "next/server";
import type { Location } from "@/generated/prisma/client";
import { diffFields, logActivity, logChanges } from "@/lib/activity";
import { describeWeekOff } from "@/lib/week-off";
import { db } from "@/lib/db";
import { requirePermission, route, readJson, notFound } from "@/lib/authz";
import { locationUpdateSchema } from "@/lib/validators";
import { assertGeofencePair, assertUniqueLocationName, serializeLocation } from "@/lib/locations";

type Ctx = { params: Promise<{ id: string }> };

const LOGGED_FIELDS = {
  name: "Name",
  latitude: "Latitude",
  longitude: "Longitude",
  radiusMeters: "Geofence radius (m)",
  timeZone: "Time zone",
  weekOff: "Weekly off",
};
const loggedView = (l: Location) => ({ ...l, weekOff: l.weekOff && describeWeekOff(l.weekOff) });

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requirePermission("attendance.manage_locations");
  const { id } = await params;
  const body = locationUpdateSchema.parse(await readJson(req));
  assertGeofencePair(body);
  const existing = await db.location.findUnique({ where: { id } });
  if (!existing) throw notFound("Location");
  if (body.name && body.name !== existing.name) await assertUniqueLocationName(body.name);
  const location = await db.location.update({ where: { id }, data: body });
  await logChanges(session, {
    action: "organization.location_updated",
    target: location,
    summary: `Updated the location ${location.name}`,
    changes: diffFields(LOGGED_FIELDS, loggedView(existing), loggedView(location)),
  });
  return NextResponse.json(serializeLocation(location));
});

/** Employees based here fall back to the organization's time zone and week-off; holidays scoped to it go with it. */
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requirePermission("attendance.manage_locations");
  const { id } = await params;
  const existing = await db.location.findUnique({ where: { id } });
  if (!existing) throw notFound("Location");
  await db.employee.updateMany({ where: { locationId: id }, data: { locationId: null } });
  await db.location.delete({ where: { id } });
  await logActivity(session, { action: "organization.location_deleted", target: existing, summary: `Deleted the location ${existing.name}` });
  return NextResponse.json({ ok: true });
});
