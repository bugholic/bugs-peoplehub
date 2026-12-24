import { NextResponse } from "next/server";
import { diffFields, logActivity, logChanges } from "@/lib/activity";
import { db } from "@/lib/db";
import { requirePermission, route, readJson } from "@/lib/authz";
import { shiftUpdateSchema } from "@/lib/validators";
import { deleteShift, updateShift } from "@/lib/shifts";

type Ctx = { params: Promise<{ id: string }> };

const LOGGED_FIELDS = {
  name: "Name",
  startTime: "Start",
  endTime: "End",
  graceMinutes: "Grace (minutes)",
  halfDayMinutes: "Half day (minutes)",
  fullDayMinutes: "Full day (minutes)",
  isDefault: "Default shift",
};

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requirePermission("attendance.manage_shifts");
  const { id } = await params;
  const body = shiftUpdateSchema.parse(await readJson(req));
  const before = await db.shift.findUnique({ where: { id } });
  const shift = await updateShift(id, body);
  await logChanges(session, {
    action: "attendance.shift_updated",
    target: shift,
    summary: `Updated the shift ${shift.name}`,
    changes: diffFields(LOGGED_FIELDS, before ?? {}, shift),
  });
  return NextResponse.json(shift);
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requirePermission("attendance.manage_shifts");
  const { id } = await params;
  const existing = await db.shift.findUnique({ where: { id }, select: { id: true, name: true } });
  await deleteShift(id);
  if (existing) await logActivity(session, { action: "attendance.shift_deleted", target: existing, summary: `Deleted the shift ${existing.name}` });
  return NextResponse.json({ ok: true });
});
