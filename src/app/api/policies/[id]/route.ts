import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requirePermission, route, notFound, badRequest } from "@/lib/authz";
import { policyUpdateSchema } from "@/lib/validators";
import { POLICY_CONTENT_TYPE, readPolicyUpload, serializePolicy } from "@/lib/policies";
import { deleteObject, policyKey, putObject } from "@/lib/storage";

type Ctx = { params: Promise<{ id: string }> };

/** Multipart: optional `title` and/or replacement `file` (PDF). */
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requirePermission("policies.manage");
  const { id } = await params;
  const existing = await db.policy.findUnique({ where: { id } });
  if (!existing) throw notFound("Policy");

  const upload = await readPolicyUpload(req, { fileRequired: false });
  const { title } = policyUpdateSchema.parse(upload.title !== undefined ? { title: upload.title } : {});
  if (title === undefined && !upload.file) throw badRequest("Send a title, a replacement PDF, or both");

  if (upload.file) {
    await putObject(policyKey(session.organizationId, id), upload.file.bytes, POLICY_CONTENT_TYPE);
  }
  const policy = await db.policy.update({
    where: { id },
    data: {
      ...(title !== undefined ? { title } : {}),
      ...(upload.file ? { fileName: upload.file.fileName, fileSize: upload.file.fileSize } : {}),
    },
  });
  return NextResponse.json(serializePolicy(policy));
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requirePermission("policies.manage");
  const { id } = await params;
  const existing = await db.policy.findUnique({ where: { id } });
  if (!existing) throw notFound("Policy");
  await deleteObject(policyKey(session.organizationId, id));
  await db.policy.delete({ where: { id } });
  return NextResponse.json({ ok: true });
});
