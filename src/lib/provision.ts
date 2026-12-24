import type { Employee } from "@/generated/prisma/client";
import { db, dbUnscoped } from "./db";
import { employeeTarget, recordActivity } from "./activity-record";
import { nextEmpCode } from "./org";
import { assertWithinEmployeeLimit } from "./subscription";
import type { RequestUser } from "./request-auth";

export const DEFAULT_LEAVE_TYPES = [
  { name: "Casual Leave", code: "CL", annualQuota: 12, paid: true, carryForward: false, allowHalfDay: true },
  { name: "Sick Leave", code: "SL", annualQuota: 10, paid: true, carryForward: false, allowHalfDay: true },
  { name: "Earned Leave", code: "EL", annualQuota: 15, paid: true, carryForward: true, allowHalfDay: true },
  { name: "Loss of Pay", code: "LOP", annualQuota: 0, paid: false, carryForward: false, allowHalfDay: false },
];

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002";
const todayUtc = () => new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);

/** A brand-new organization starts with the standard leave types; it manages everything else itself. */
async function ensureOrgDefaults() {
  if ((await db.leaveType.count()) > 0) return;
  try {
    await db.leaveType.createMany({ data: DEFAULT_LEAVE_TYPES });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e; // a concurrent first request already seeded them
  }
}

function nameParts(user: RequestUser, email: string): { firstName: string; lastName: string } {
  const full = user.name?.trim();
  if (user.firstName?.trim()) return { firstName: user.firstName.trim(), lastName: user.lastName?.trim() ?? "" };
  if (full) {
    const parts = full.split(/\s+/).filter(Boolean);
    return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
  }
  return { firstName: email.split("@")[0], lastName: "" };
}

/**
 * Called the first time an authenticated member reaches the app. Links them to an
 * existing directory record (same verified email, not yet linked) or creates one.
 * Returns null when there's no verified email to identify them by, or the email
 * already belongs to a different, linked employee. `user` is omitted by callers
 * that only have a user id; they are loaded from the User table.
 */
export async function provisionEmployee(
  userId: string,
  organizationId: string,
  user?: RequestUser | null,
): Promise<Employee | null> {
  if (user === undefined) {
    const row = await dbUnscoped.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, emailVerified: true, image: true },
    });
    user =
      row && row.emailVerified
        ? {
            id: row.id,
            email: row.email,
            name: row.name,
            emailVerified: row.emailVerified,
            image: row.image,
            ...nameParts({ id: row.id, email: row.email, name: row.name, emailVerified: true }, row.email),
          }
        : null;
  }
  if (!user || !user.email || !user.emailVerified) return null;
  const email = user.email.toLowerCase();

  await ensureOrgDefaults();

  const unlinked = await db.employee.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, clerkUserId: null },
  });
  if (unlinked) {
    const employee = await db.employee.update({ where: { id: unlinked.id }, data: { clerkUserId: userId } });
    const target = employeeTarget(employee);
    await recordActivity(organizationId, target, "APP", { action: "employees.linked", target, summary: `Signed in for the first time and was linked to employee ${employee.empCode}` });
    return employee;
  }

  // A brand-new record counts against the plan's active-employee cap.
  await assertWithinEmployeeLimit(organizationId, 1);

  // Leave balances aren't created here: src/lib/leave.ts#ensureBalances creates them
  // (prorated by joinDate) on first use, for this and every other way an employee is added.
  const empCode = await nextEmpCode(organizationId);
  const { firstName, lastName } = nameParts(user, email);
  try {
    const employee = await db.employee.create({
      data: {
        empCode,
        firstName: firstName || email.split("@")[0],
        lastName,
        email,
        joinDate: todayUtc(),
        clerkUserId: userId,
      },
    });
    const target = employeeTarget(employee);
    await recordActivity(organizationId, target, "APP", { action: "employees.self_created", target, summary: `Signed in for the first time and was added as employee ${empCode}` });
    return employee;
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Lost a race for this user (concurrent first requests) -> use the winner's row.
    // Otherwise the email already belongs to a different, linked employee.
    return db.employee.findFirst({ where: { clerkUserId: userId } });
  }
}
