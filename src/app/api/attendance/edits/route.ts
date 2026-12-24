import { NextResponse } from "next/server";
import { employeeTargetById, logActivity } from "@/lib/activity";
import { assertCanViewEmployee, readJson, requirePermission, requireSession, route } from "@/lib/authz";
import { attendanceEditSchema, attendanceEditsQuery, parseQuery } from "@/lib/validators";
import { editAttendanceDay, listAttendanceEdits } from "@/lib/attendance-admin";
import { formatDate, monthRange } from "@/lib/dates";

/** Audit trail of admin edits/imports for one employee (optionally one month). Visible to whoever can see their attendance. */
export const GET = route(async (req) => {
  const session = await requireSession();
  const q = parseQuery(attendanceEditsQuery, req);
  await assertCanViewEmployee(session, q.employeeId, "attendance");
  return NextResponse.json({ items: await listAttendanceEdits(q.employeeId, q.month ? monthRange(q.month) : undefined) });
});

/** Set or clear one day of someone else's attendance (attendance.edit); audited and the employee is notified. */
export const POST = route(async (req) => {
  const session = await requirePermission("attendance.edit");
  const body = attendanceEditSchema.parse(await readJson(req));
  const edit = await editAttendanceDay(body, session.employeeId);
  const target = await employeeTargetById(body.employeeId);
  await logActivity(session, {
    action: "attendance.edited",
    target,
    summary: `${edit.after ? "Edited" : "Cleared"} ${target.name}'s attendance on ${formatDate(body.date)}: ${body.reason}`,
    changes: edit.after ? [{ field: "New times", from: null, to: `${body.checkIn} – ${body.checkOut}` }] : [],
  });
  return NextResponse.json(edit, { status: 201 });
});
