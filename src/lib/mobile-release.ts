import { z } from "zod";
import { ANDROID_APK_URL } from "./mobile-app";

/** `version.json`, published next to the APK by the mobile repo's release workflow. */
const manifestSchema = z.object({
  versionName: z.string(),
  versionCode: z.number().int().positive(),
  apkUrl: z.url({ protocol: /^https$/ }),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().positive(),
});

export type AndroidRelease = z.infer<typeof manifestSchema> & {
  /** Installed versions below this must update before the app can be used. 0 = none. */
  minVersionCode: number;
};

const REVALIDATE_SECONDS = 300;

/** 1.2.3 -> 10203, as in mobile/app.config.js; 0 when unset or malformed. */
export function versionCode(version: string | undefined): number {
  const m = /^(\d+)\.(\d{1,2})\.(\d{1,2})$/.exec(version?.trim() ?? "");
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0;
}

/**
 * The newest published Android app, or null when none is (or it can't be read). A release asset is a plain
 * download, so this doesn't touch GitHub's rate-limited API. `minVersionCode` never exceeds the published
 * version: a wrong MOBILE_MIN_VERSION must not lock people out with nothing to install.
 */
export async function latestAndroidRelease(): Promise<AndroidRelease | null> {
  if (!ANDROID_APK_URL) return null;
  try {
    const res = await fetch(new URL("version.json", ANDROID_APK_URL), {
      next: { revalidate: REVALIDATE_SECONDS },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const release = manifestSchema.parse(await res.json());
    return { ...release, minVersionCode: Math.min(versionCode(process.env.MOBILE_MIN_VERSION), release.versionCode) };
  } catch (err) {
    console.error("mobile release manifest failed", err);
    return null;
  }
}
