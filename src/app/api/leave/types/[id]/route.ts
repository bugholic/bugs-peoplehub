import { NextResponse } from "next/server";
import { diffFields, logChanges } from "@/lib/activity";
import { db } from "@/lib/db";
import { requirePermission, route, readJson, conflict } from "@/lib/authz";
import { updateLeaveType } from "@/lib/leave";
import { leaveTypeUpdateSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ id: string }> };

const LOGGED_FIELDS = {
  name: "Name",
  code: "Code",
  annualQuota: "Annual quota (days)",
  paid: "Paid",
  carryForward: "Carry forward",
  maxCarryForward: "Carry-forward cap (days)",
  allowHalfDay: "Half days allowed",
  active: "Active",
};

/**
 * Edit a leave type. Carry-forward settings apply immediately (carry is computed on read).
 * A new annualQuota also moves this year's and next year's existing balances by the
 * difference, logged as QUOTA_CHANGE adjustments (see src/lib/leave.ts#updateLeaveType).
 */
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requirePermission("leave.manage_types");
  const { id } = await params;
  const body = leaveTypeUpdateSchema.parse(await readJson(req));

  if (body.name !== undefined || body.code !== undefined) {
    const clash = await db.leaveType.findFirst({
      where: {
        id: { not: id },
        OR: [...(body.name ? [{ name: body.name }] : []), ...(body.code ? [{ code: body.code }] : [])],
      },
    });
    if (clash) throw conflict("A leave type with this name or code already exists", "DUPLICATE");
  }

  const before = await db.leaveType.findUnique({ where: { id } });
  const { type, balancesUpdated } = await updateLeaveType(id, body, session.employeeId);
  await logChanges(session, {
    action: "leave.type_updated",
    target: type,
    summary: `Updated the leave type ${type.name}${balancesUpdated ? `, changing ${balancesUpdated} balance${balancesUpdated === 1 ? "" : "s"}` : ""}`,
    changes: diffFields(LOGGED_FIELDS, before ?? {}, type),
  });
  return NextResponse.json({ ...type, balancesUpdated });
});
