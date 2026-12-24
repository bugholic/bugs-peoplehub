import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { requireSession, requirePermission, route, readJson, conflict } from "@/lib/authz";
import { leaveTypeSchema } from "@/lib/validators";

export const GET = route(async () => {
  await requireSession();
  const types = await db.leaveType.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  return NextResponse.json({ items: types });
});

export const POST = route(async (req) => {
  const session = await requirePermission("leave.manage_types");
  const body = leaveTypeSchema.parse(await readJson(req));
  const existing = await db.leaveType.findFirst({ where: { OR: [{ name: body.name }, { code: body.code }] } });
  if (existing) throw conflict("A leave type with this name or code already exists", "DUPLICATE");
  const type = await db.leaveType.create({ data: body });
  await logActivity(session, { action: "leave.type_created", target: type, summary: `Created the leave type ${type.name} (${type.annualQuota} days a year)` });
  return NextResponse.json(type, { status: 201 });
});
