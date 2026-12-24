import { NextResponse } from "next/server";
import { employeeTarget, logActivity } from "@/lib/activity";
import { formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { forbidden, requirePermission, route, notFound } from "@/lib/authz";
import { decisionSchema } from "@/lib/validators";
import { onRemoteDecided } from "@/lib/notification-events";
import { decideRemoteRequest, remoteRequestInclude, serializeRemoteRequest } from "@/lib/attendance";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requirePermission("attendance.remote_approve");
  const { id } = await params;
  const { note } = decisionSchema.parse(await req.json().catch(() => ({})));
  const existing = await db.remoteWorkRequest.findUnique({ where: { id } });
  if (!existing) throw notFound("Remote work request");
  if (existing.employeeId === session.employeeId) throw forbidden("You can't approve your own request");
  await decideRemoteRequest(id, session.employeeId, false, note);
  await onRemoteDecided(id, session.employeeId);
  const updated = await db.remoteWorkRequest.findUniqueOrThrow({ where: { id }, include: remoteRequestInclude });
  const target = employeeTarget(updated.employee);
  await logActivity(session, { action: "attendance.remote_rejected", target, summary: `Rejected ${target.name}'s remote work on ${formatDate(updated.date)}` });
  return NextResponse.json(serializeRemoteRequest(updated));
});
