import { NextResponse } from "next/server";
import { requireSession, route, readJson } from "@/lib/authz";
import { builtInRoleSchema } from "@/lib/validators";
import { organizationRoleDefaults, setBuiltInRoleDefaults } from "@/lib/access-roles";
import { defaultPermissions } from "@/lib/permissions";
import { ensureOrganization } from "@/lib/org";

/**
 * Changes what a built-in org role (MANAGER or EMPLOYEE) grants to members who have no custom
 * role; `permissions: null` restores the factory default. ADMIN can't be changed: it always holds
 * everything. Org admins only, like the rest of role management, so nobody can escalate themselves.
 * Members pick up the change on their next request (permissions are resolved per request).
 */
export const PUT = route(async (req) => {
  const session = await requireSession("ADMIN");
  const body = builtInRoleSchema.parse(await readJson(req));
  await ensureOrganization(session.organizationId);
  await setBuiltInRoleDefaults(session.organizationId, body.role, body.permissions);
  const defaults = await organizationRoleDefaults(session.organizationId);
  return NextResponse.json({
    role: body.role,
    permissions: defaultPermissions(body.role, defaults),
    customized: defaults[body.role] !== undefined,
  });
});
