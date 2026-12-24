import { NextResponse } from "next/server";
import { employeeTargetById, logActivity } from "@/lib/activity";
import { formatDate } from "@/lib/dates";
import { db } from "@/lib/db";
import { requireSession, route, notFound, assertCanApprove } from "@/lib/authz";
import { decisionSchema } from "@/lib/validators";
import { onRegularizationDecided } from "@/lib/notification-events";
import { decideRegularization } from "@/lib/attendance";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const { note } = decisionSchema.parse(await req.json().catch(() => ({})));
  const existing = await db.regularizationRequest.findUnique({ where: { id } });
  if (!existing) throw notFound("Regularization request");
  await assertCanApprove(session, existing.employeeId, "attendance", existing.approverId);
  const updated = await decideRegularization(id, session.employeeId, false, note);
  await onRegularizationDecided(id, session.employeeId);
  const target = await employeeTargetById(existing.employeeId);
  await logActivity(session, { action: "attendance.correction_rejected", target, summary: `Rejected ${target.name}'s attendance correction for ${formatDate(existing.date)}` });
  return NextResponse.json(updated);
});
