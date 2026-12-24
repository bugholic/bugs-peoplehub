import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { requireSession, requirePermission, route, readJson } from "@/lib/authz";
import { locationCreateSchema } from "@/lib/validators";
import { assertGeofencePair, assertUniqueLocationName, serializeLocation } from "@/lib/locations";

export const GET = route(async () => {
  await requireSession();
  const locations = await db.location.findMany({ orderBy: { name: "asc" } });
  return NextResponse.json({ items: locations.map(serializeLocation) });
});

export const POST = route(async (req) => {
  const session = await requirePermission("attendance.manage_locations");
  const body = locationCreateSchema.parse(await readJson(req));
  assertGeofencePair(body);
  await assertUniqueLocationName(body.name);
  const location = await db.location.create({ data: body });
  await logActivity(session, { action: "organization.location_created", target: location, summary: `Added the location ${location.name}` });
  return NextResponse.json(serializeLocation(location), { status: 201 });
});
