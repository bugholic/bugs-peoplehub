import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { requireSession, route } from "@/lib/authz";
import { cancelLeave, describeLeave, leaveRequestInclude, serializeLeaveRequest } from "@/lib/leave";
import { db } from "@/lib/db";
import { onLeaveCancelled } from "@/lib/notification-events";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  await cancelLeave(id, session.employeeId);
  await onLeaveCancelled(id, session.organizationId);
  const full = await db.leaveRequest.findUniqueOrThrow({ where: { id }, include: leaveRequestInclude });
  const request = serializeLeaveRequest(full);
  await logActivity(session, { action: "leave.cancelled", target: request.employee, summary: `Cancelled their ${describeLeave(request)}` });
  return NextResponse.json(request);
});
