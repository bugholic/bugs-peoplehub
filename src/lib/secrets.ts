import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { ApiError } from "./errors";

/**
 * Encryption at rest for credentials organizations give us (email App Passwords, SMTP passwords,
 * API keys): AES-256-GCM, so a tampered value fails to decrypt instead of decrypting to garbage.
 *
 * The key is derived (HKDF-SHA256) from SECRETS_KEY, any long random string, e.g. the output of
 * `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Changing it makes
 * every saved credential unreadable (they have to be entered again), so keep it stable per deployment.
 *
 * Stored format: `v1.<iv>.<auth tag>.<ciphertext>`, each base64url.
 */

const VERSION = "v1";
type Env = Record<string, string | undefined>;

function key(env: Env): Buffer {
  const secret = env.SECRETS_KEY;
  if (!secret || secret.length < 16) {
    throw new ApiError(503, "SECRETS_KEY_MISSING", "The server needs SECRETS_KEY (a long random string) to store credentials");
  }
  return Buffer.from(hkdfSync("sha256", secret, "peoplehub", "credentials-v1", 32));
}

export const secretsAvailable = (env: Env = process.env) => !!env.SECRETS_KEY && env.SECRETS_KEY.length >= 16;

export function encryptSecret(plain: string, env: Env = process.env): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(env), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** Throws if the value was tampered with, isn't ours, or SECRETS_KEY changed since it was saved. */
export function decryptSecret(stored: string, env: Env = process.env): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== VERSION || !iv || !tag || data === undefined) throw new Error("Unrecognized secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(env), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
