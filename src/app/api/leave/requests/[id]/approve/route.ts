import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { requireSession, route, notFound, assertCanApprove } from "@/lib/authz";
import { onLeaveDecided } from "@/lib/notification-events";
import { decisionSchema } from "@/lib/validators";
import { approveLeave, describeLeave, leaveRequestInclude, serializeLeaveRequest } from "@/lib/leave";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const { note } = decisionSchema.parse(await req.json().catch(() => ({})));
  const existing = await db.leaveRequest.findUnique({ where: { id } });
  if (!existing) throw notFound("Leave request");
  await assertCanApprove(session, existing.employeeId, "leave", existing.approverId);
  await approveLeave(id, session.employeeId, note);
  await onLeaveDecided(id, session.employeeId);
  const full = await db.leaveRequest.findUniqueOrThrow({ where: { id }, include: leaveRequestInclude });
  const request = serializeLeaveRequest(full);
  await logActivity(session, { action: "leave.approved", target: request.employee, summary: `Approved ${request.employee.name}'s ${describeLeave(request)}` });
  return NextResponse.json(request);
});
