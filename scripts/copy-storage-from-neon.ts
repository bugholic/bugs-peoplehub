/**
 * One-off: copies every object in the old Neon `assets` bucket to the Supabase Storage bucket
 * of the same name (create it first, private).
 *
 *   source (Neon):   AWS_ENDPOINT_URL_S3 / AWS_REGION / AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
 *   target (Supabase): SUPABASE_ENDPOINT_URL_S3 / STORAGE_REGION / SUPABASE_ACCESS_KEY_ID / SUPABASE_SECRET_ACCESS_KEY
 *
 *   npx tsx scripts/copy-storage-from-neon.ts
 */
import { config } from "dotenv";
config({ path: [".env.local", ".env"] });
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const SRC_BUCKET = "assets";
const DST_BUCKET = process.env.SUPABASE_STORAGE_BUCKET ?? "assets";
const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`Set ${k}`);
  return v;
};

async function main() {
  const src = new S3Client({
    forcePathStyle: true,
    endpoint: need("AWS_ENDPOINT_URL_S3"),
    region: need("AWS_REGION"),
    credentials: { accessKeyId: need("AWS_ACCESS_KEY_ID"), secretAccessKey: need("AWS_SECRET_ACCESS_KEY") },
  });
  const dst = new S3Client({
    forcePathStyle: true,
    endpoint: need("SUPABASE_ENDPOINT_URL_S3"),
    region: need("STORAGE_REGION"),
    credentials: { accessKeyId: need("SUPABASE_ACCESS_KEY_ID"), secretAccessKey: need("SUPABASE_SECRET_ACCESS_KEY") },
  });

  let token: string | undefined;
  let copied = 0;
  do {
    const page = await src.send(new ListObjectsV2Command({ Bucket: SRC_BUCKET, ContinuationToken: token }));
    for (const o of page.Contents ?? []) {
      const got = await src.send(new GetObjectCommand({ Bucket: SRC_BUCKET, Key: o.Key! }));
      const body = await got.Body!.transformToByteArray();
      await dst.send(
        new PutObjectCommand({ Bucket: DST_BUCKET, Key: o.Key!, Body: body, ContentType: got.ContentType }),
      );
      copied++;
      console.log(`copied ${o.Key} (${body.length} bytes)`);
    }
    token = page.NextContinuationToken;
  } while (token);
  console.log(`Done: ${copied} objects.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
