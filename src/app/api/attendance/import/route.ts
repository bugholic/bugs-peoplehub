import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { readJson, requirePermission, route } from "@/lib/authz";
import { attendanceImportSchema } from "@/lib/validators";
import { importAttendance } from "@/lib/attendance-admin";

/**
 * Attendance CSV import (attendance.edit). Columns: employee (code or email), date (YYYY-MM-DD),
 * checkIn, checkOut (HH:mm in the employee's zone), optional reason. `dryRun` (default true)
 * only validates and reports what would change; with `dryRun: false` it applies all rows or,
 * if any row has an error, none.
 */
export const POST = route(async (req) => {
  const session = await requirePermission("attendance.edit");
  const body = attendanceImportSchema.parse(await readJson(req));
  const result = await importAttendance(body.csv, session.employeeId, { dryRun: body.dryRun, reason: body.reason });
  if (result.applied) {
    const people = [...new Set(result.rows.flatMap((r) => (r.employee && r.action !== "unchanged" ? [r.employee.name] : [])))];
    await logActivity(session, {
      action: "attendance.imported",
      summary: `Imported ${result.applied} day${result.applied === 1 ? "" : "s"} of attendance from CSV for ${people.length} ${people.length === 1 ? "person" : "people"}`,
      changes: [{ field: "Employees", from: null, to: people.join(", ") }],
    });
  }
  return NextResponse.json(result);
});
