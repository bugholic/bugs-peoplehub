import { dbUnscoped } from "./db";
import { formatEmpCode } from "./emp-code";
import { ApiError } from "./errors";

/** The organization is created by the Better Auth organization hook (or the import script). */
export async function ensureOrganization(organizationId: string) {
  const existing = await dbUnscoped.organization.findUnique({ where: { id: organizationId } });
  if (!existing) throw new ApiError(404, "ORGANIZATION_NOT_FOUND", "Organization not found");
  return existing;
}

/**
 * Next employee code for the organization, e.g. "AC001". The serial is an atomic
 * increment, so concurrent calls never get the same number (gaps are possible if a
 * later insert fails; codes are never reused).
 */
export async function nextEmpCode(organizationId: string): Promise<string> {
  await ensureOrganization(organizationId);
  const { empPrefix, empSerial } = await dbUnscoped.organization.update({
    where: { id: organizationId },
    data: { empSerial: { increment: 1 } },
    select: { empPrefix: true, empSerial: true },
  });
  return formatEmpCode(empPrefix, empSerial);
}
