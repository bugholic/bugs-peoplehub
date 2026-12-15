import { currentUser, type User } from "@clerk/nextjs/server";
import type { Employee } from "@/generated/prisma/client";
import { db } from "./db";
import { nextEmpCode } from "./org";
import { assertWithinEmployeeLimit } from "./subscription";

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

/**
 * Called the first time a Clerk org member reaches the app. Links them to an
 * existing directory record (same verified email, not yet linked) or creates one.
 * Returns null when there's no verified email to identify them by, or the email
 * already belongs to a different, linked employee.
 *
 * `loadUser` defaults to the signed-in request's user. Callers without a Clerk session token
 * (the MCP endpoint, which has only an OAuth access token) load it from the Backend API instead.
 */
export async function provisionEmployee(
  clerkUserId: string,
  organizationId: string,
  loadUser: () => Promise<User | null> = currentUser,
): Promise<Employee | null> {
  const user = await loadUser();
  const primary = user?.emailAddresses.find((e) => e.id === user.primaryEmailAddressId);
  if (!user || !primary || primary.verification?.status !== "verified") return null;
  const email = primary.emailAddress.toLowerCase();

  await ensureOrgDefaults();

  const unlinked = await db.employee.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, clerkUserId: null },
  });
  if (unlinked) return db.employee.update({ where: { id: unlinked.id }, data: { clerkUserId } });

  // A brand-new record counts against the plan's active-employee cap.
  await assertWithinEmployeeLimit(organizationId, 1);

  // Leave balances aren't created here: src/lib/leave.ts#ensureBalances creates them
  // (prorated by joinDate) on first use, for this and every other way an employee is added.
  const empCode = await nextEmpCode(organizationId);
  try {
    return await db.employee.create({
      data: {
        empCode,
        firstName: user.firstName || email.split("@")[0],
        lastName: user.lastName ?? "",
        email,
        joinDate: todayUtc(),
        clerkUserId,
      },
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    // Lost a race for this user (concurrent first requests) -> use the winner's row.
    // Otherwise the email already belongs to a different, linked employee.
    return db.employee.findFirst({ where: { clerkUserId } });
  }
}
