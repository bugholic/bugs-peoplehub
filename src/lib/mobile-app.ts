/**
 * Where the Android APK is downloaded from. Hosted outside the app (e.g. a GitHub Release),
 * set at build time; the download links are hidden while it is unset.
 */
export const ANDROID_APK_URL: string | null = process.env.NEXT_PUBLIC_ANDROID_APK_URL || null;
