import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/** Private Supabase Storage bucket (create it in the dashboard: Storage -> New bucket, public off). */
export const BUCKET = process.env.SUPABASE_STORAGE_BUCKET ?? "assets";
export { MAX_PHOTO_BYTES, MAX_BANNER_BYTES, MAX_POLICY_BYTES } from "./upload-limits";

// Supabase Storage speaks S3. Explicit SUPABASE_* / STORAGE_REGION vars (not AWS_*, which the Neon
// CLI also writes to .env.local). Path-style addressing is required.
const globalForS3 = globalThis as unknown as { s3?: S3Client };
const s3 =
  globalForS3.s3 ??
  new S3Client({
    forcePathStyle: true,
    endpoint: process.env.SUPABASE_ENDPOINT_URL_S3,
    region: process.env.STORAGE_REGION,
    credentials: {
      accessKeyId: process.env.SUPABASE_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.SUPABASE_SECRET_ACCESS_KEY ?? "",
    },
  });
if (process.env.NODE_ENV !== "production") globalForS3.s3 = s3;

/** Everything an organization stores lives under this prefix. */
export const organizationPrefix = (organizationId: string) => `orgs/${organizationId}/`;

/** Tenant-prefixed so one org's objects can never be addressed with another org's id. */
export const photoKey = (organizationId: string, employeeId: string) =>
  `orgs/${organizationId}/employees/${employeeId}/photo`;

export const bannerKey = (organizationId: string) => `orgs/${organizationId}/banner`;

export const policyKey = (organizationId: string, policyId: string) => `orgs/${organizationId}/policies/${policyId}.pdf`;

/** Identify a PDF from its bytes (never trust the client's Content-Type or file extension). */
export function isPdf(b: Uint8Array): boolean {
  return b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d;
}

/** Identify the image from its bytes (never trust the client's Content-Type). */
export function sniffImage(b: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function putObject(key: string, body: Uint8Array, contentType: string) {
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: contentType }));
}

export async function getObject(key: string) {
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    return res.Body ? { body: res.Body, contentType: res.ContentType ?? "application/octet-stream" } : null;
  } catch (e) {
    if ((e as { name?: string }).name === "NoSuchKey") return null;
    throw e;
  }
}

export async function deleteObject(key: string) {
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
}

/** Deletes every object under `prefix`, which must end in "/" so "orgs/a/" can never match "orgs/ab/…". */
export async function deleteObjectsWithPrefix(prefix: string) {
  if (!/^orgs\/[^/]+\/$/.test(prefix)) throw new Error(`Refusing to delete prefix "${prefix}"`);
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: BUCKET, Prefix: prefix, ContinuationToken: token }));
    for (const o of page.Contents ?? []) if (o.Key) keys.push(o.Key);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  for (let i = 0; i < keys.length; i += 20) await Promise.all(keys.slice(i, i + 20).map(deleteObject));
}
