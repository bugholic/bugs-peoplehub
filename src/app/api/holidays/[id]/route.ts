import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { requirePermission, route, notFound } from "@/lib/authz";

type Ctx = { params: Promise<{ id: string }> };

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requirePermission("holidays.manage");
  const { id } = await params;
  const existing = await db.holiday.findUnique({ where: { id } });
  if (!existing) throw notFound("Holiday");
  await db.holiday.delete({ where: { id } });
  await logActivity(session, { action: "leave.holiday_deleted", target: existing, summary: `Deleted the holiday ${existing.name} on ${formatDate(existing.date)}` });
  return NextResponse.json({ ok: true });
});
