import { badRequest } from "./errors";
import { MAX_POLICY_BYTES, isPdf } from "./storage";
import { formatBytes } from "./upload-limits";

export const POLICY_CONTENT_TYPE = "application/pdf";

export type PolicyUpload = {
  title?: string;
  file: { bytes: Uint8Array; fileName: string; fileSize: number } | null;
};

/**
 * Reads the multipart "title" and optional "file" of a policy request and validates the PDF
 * by its bytes, not by the client's Content-Type or file extension.
 */
export async function readPolicyUpload(req: Request, opts: { fileRequired: boolean }): Promise<PolicyUpload> {
  const form = await req.formData().catch(() => null);
  if (!form) throw badRequest('Send multipart form fields "title" and "file"');
  const rawTitle = form.get("title");
  const title = typeof rawTitle === "string" ? rawTitle : undefined;
  const rawFile = form.get("file");
  const picked = rawFile instanceof File && rawFile.size > 0 ? rawFile : null;
  if (!picked) {
    if (opts.fileRequired) throw badRequest('Send the policy PDF as multipart form field "file"', "POLICY_FILE");
    return { title, file: null };
  }
  if (picked.size > MAX_POLICY_BYTES) {
    throw badRequest(`PDF is ${formatBytes(picked.size)}; the maximum is ${formatBytes(MAX_POLICY_BYTES)}`, "POLICY_SIZE");
  }
  const bytes = new Uint8Array(await picked.arrayBuffer());
  if (!isPdf(bytes)) throw badRequest("Policy must be a PDF file", "POLICY_TYPE");
  return { title, file: { bytes, fileName: picked.name || "policy.pdf", fileSize: picked.size } };
}

export type PolicyRecord = {
  id: string;
  title: string;
  fileName: string;
  fileSize: number;
  createdAt: Date;
  updatedAt: Date;
};

export function serializePolicy(p: PolicyRecord) {
  return {
    id: p.id,
    title: p.title,
    fileName: p.fileName,
    fileSize: p.fileSize,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    pdfUrl: `/api/policies/${p.id}/pdf`,
  };
}
