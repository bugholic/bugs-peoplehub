import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { requireSession, requirePermission, route, readJson } from "@/lib/authz";
import { shiftCreateSchema } from "@/lib/validators";
import { createShift, listShifts } from "@/lib/shifts";

export const GET = route(async () => {
  await requireSession();
  return NextResponse.json({ items: await listShifts() });
});

export const POST = route(async (req) => {
  const session = await requirePermission("attendance.manage_shifts");
  const body = shiftCreateSchema.parse(await readJson(req));
  const shift = await createShift(body);
  await logActivity(session, { action: "attendance.shift_created", target: shift, summary: `Created the shift ${shift.name} (${shift.startTime}–${shift.endTime})` });
  return NextResponse.json(shift, { status: 201 });
});
