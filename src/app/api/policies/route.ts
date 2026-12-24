import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { db } from "@/lib/db";
import { requireSession, requirePermission, route } from "@/lib/authz";
import { policyCreateSchema } from "@/lib/validators";
import { POLICY_CONTENT_TYPE, readPolicyUpload, serializePolicy } from "@/lib/policies";
import { policyKey, putObject } from "@/lib/storage";

/** Company policy PDFs for the dashboard home, newest first. Readable by every member. */
export const GET = route(async () => {
  await requireSession();
  const policies = await db.policy.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({ items: policies.map(serializePolicy) });
});

/** Multipart: `title` + `file` (PDF, max 4 MB, checked by its bytes). */
export const POST = route(async (req) => {
  const session = await requirePermission("policies.manage");
  const upload = await readPolicyUpload(req, { fileRequired: true });
  const { title } = policyCreateSchema.parse({ title: upload.title });
  const file = upload.file!;
  const policy = await db.policy.create({
    data: { title, fileName: file.fileName, fileSize: file.fileSize },
  });
  try {
    await putObject(policyKey(session.organizationId, policy.id), file.bytes, POLICY_CONTENT_TYPE);
  } catch (err) {
    // Don't leave a row pointing at a PDF that was never stored.
    await db.policy.delete({ where: { id: policy.id } }).catch(() => {});
    throw err;
  }
  await logActivity(session, { action: "policies.created", target: { id: policy.id, name: policy.title }, summary: `Published the policy ${policy.title}` });
  return NextResponse.json(serializePolicy(policy), { status: 201 });
});
