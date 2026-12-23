import { NextResponse } from "next/server";
import { badRequest, readJson, route } from "@/lib/authz";
import { requirePlatformAdminApi } from "@/lib/platform-auth";
import { deleteOrganization, requireOrganization } from "@/lib/platform-organizations";
import { deleteOrganizationSchema } from "@/lib/validators";

type Ctx = { params: Promise<{ organizationId: string }> };

/** Permanently deletes the organization and all its data. The body repeats its name as confirmation. */
export const DELETE = route<Ctx>(async (req, ctx) => {
  const admin = await requirePlatformAdminApi();
  const { organizationId } = await ctx.params;
  const org = await requireOrganization(organizationId);
  const { confirmName } = deleteOrganizationSchema.parse(await readJson(req));
  if (confirmName.trim() !== org.name.trim()) throw badRequest("Type the organization's exact name to delete it", "NAME_MISMATCH");

  const result = await deleteOrganization(organizationId);
  // The organization's own history goes with it, so the server log is the only record of who did this.
  console.info("platform: organization deleted", { organizationId, name: org.name, actorId: admin.id, actorEmail: admin.email });
  return NextResponse.json({ ok: true, ...result });
});
