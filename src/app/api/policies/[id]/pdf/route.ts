import { db } from "@/lib/db";
import { requireSession, route, notFound } from "@/lib/authz";
import { POLICY_CONTENT_TYPE } from "@/lib/policies";
import { getObject, policyKey } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

/** Streams a policy PDF to any member. Auth + tenant checked here; the bucket stays private. */
export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const policy = await db.policy.findUnique({ where: { id }, select: { id: true, fileName: true } });
  if (!policy) throw notFound("Policy");

  const obj = await getObject(policyKey(session.organizationId, id));
  if (!obj) throw notFound("Policy PDF");

  const asciiName = policy.fileName.replace(/[^\x20-\x7e]|["\\]/g, "_") || "policy.pdf";
  return new Response(obj.body.transformToWebStream(), {
    headers: {
      "Content-Type": POLICY_CONTENT_TYPE,
      "Content-Disposition": `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(policy.fileName)}`,
      // Replacements reuse the same URL, so never serve a stale PDF after an update.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
