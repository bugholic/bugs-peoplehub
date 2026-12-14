import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, secretsAvailable } from "../secrets";
import { ApiError } from "../errors";

const ENV = { SECRETS_KEY: "test-secrets-key-0123456789abcdef" };

describe("secrets (AES-256-GCM at rest)", () => {
  it("round-trips, with a fresh IV each time and no plaintext in the stored value", () => {
    const a = encryptSecret("abcdefghijklmnop", ENV);
    const b = encryptSecret("abcdefghijklmnop", ENV);
    expect(a).not.toBe(b);
    expect(a).not.toContain("abcdefghijklmnop");
    expect(a.startsWith("v1.")).toBe(true);
    expect(decryptSecret(a, ENV)).toBe("abcdefghijklmnop");
  });

  it("refuses a tampered value or a different key", () => {
    const stored = encryptSecret("re_live_key", ENV);
    const [v, iv, tag, data] = stored.split(".");
    const flipped = data.slice(0, -2) + (data.at(-2) === "A" ? "B" : "A") + data.at(-1);
    expect(() => decryptSecret([v, iv, tag, flipped].join("."), ENV)).toThrow();
    expect(() => decryptSecret(stored, { SECRETS_KEY: "another-key-entirely-0123456789" })).toThrow();
    expect(() => decryptSecret("plaintext", ENV)).toThrow("Unrecognized secret format");
  });

  it("needs SECRETS_KEY (503 SECRETS_KEY_MISSING), at least 16 characters", () => {
    expect(secretsAvailable({})).toBe(false);
    expect(secretsAvailable({ SECRETS_KEY: "short" })).toBe(false);
    expect(secretsAvailable(ENV)).toBe(true);
    try {
      encryptSecret("x", {});
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(503);
      expect((err as ApiError).code).toBe("SECRETS_KEY_MISSING");
    }
  });
});
