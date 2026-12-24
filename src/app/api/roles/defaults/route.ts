import { NextResponse } from "next/server";
import { diffList, logChanges } from "@/lib/activity";
import { dbUnscoped } from "@/lib/db";
import { requireSession, route, readJson } from "@/lib/authz";
import { builtInRoleSchema } from "@/lib/validators";
import { BUILT_IN_ROLE_LABEL, organizationRoleDefaults, setBuiltInRoleDefaults } from "@/lib/access-roles";
import { defaultPermissions, parseRoleDefaults, permissionLabels } from "@/lib/permissions";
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
  // Read directly: organizationRoleDefaults() is memoised per request and would return this again after the write.
  const before = await dbUnscoped.organization.findUniqueOrThrow({ where: { id: session.organizationId }, select: { roleDefaults: true } });
  await setBuiltInRoleDefaults(session.organizationId, body.role, body.permissions);
  const defaults = await organizationRoleDefaults(session.organizationId);
  const permissions = defaultPermissions(body.role, defaults);
  await logChanges(session, {
    action: "roles.defaults_updated",
    target: { name: BUILT_IN_ROLE_LABEL[body.role] },
    summary: `${body.permissions ? "Changed" : "Reset"} the built-in ${BUILT_IN_ROLE_LABEL[body.role]} role's permissions`,
    changes: diffList("Permissions", permissionLabels(defaultPermissions(body.role, parseRoleDefaults(before.roleDefaults))), permissionLabels(permissions)),
  });
  return NextResponse.json({
    role: body.role,
    permissions,
    customized: defaults[body.role] !== undefined,
  });
});
