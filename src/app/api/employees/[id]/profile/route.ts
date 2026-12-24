import { NextResponse } from "next/server";
import { employeeTargetById, logActivity } from "@/lib/activity";
import { PROFILE_FIELDS } from "@/lib/profile-fields";
import { readJson, requireSession, route, forbidden } from "@/lib/authz";
import { employeeProfileSchema } from "@/lib/validators";
import { accessFor, getProfile, updateProfile } from "@/lib/employee-profile";
import { assertCanSeeEmployee } from "@/lib/visibility";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Extended profile of an employee, limited to the sections the caller may see
 * (personal / emergency / employment: self, direct manager, employees.edit;
 * sensitive: self, employees.view_sensitive, employees.edit_sensitive). `access` says which
 * sections can be seen and edited so the UI can render accordingly.
 */
export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  await assertCanSeeEmployee(session, id);
  const access = await accessFor(session, id);
  if (!Object.values(access.view).some(Boolean)) throw forbidden();
  return NextResponse.json(await getProfile(id, access));
});

/** Partial update; every field must be in a section the caller can edit, else 403 and nothing changes. */
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const access = await accessFor(session, id);
  const patch = employeeProfileSchema.parse(await readJson(req));
  const profile = await updateProfile(id, patch, access);
  // Field names only: these are personal, identity and bank details.
  const fields = PROFILE_FIELDS.filter((f) => f.key in patch).map((f) => f.label);
  if (fields.length) {
    const target = await employeeTargetById(id);
    const whose = id === session.employeeId ? "their own" : `${target.name}'s`;
    await logActivity(session, { action: "employees.profile_updated", target, summary: `Updated ${whose} profile: ${fields.join(", ")}` });
  }
  return NextResponse.json(profile);
});
