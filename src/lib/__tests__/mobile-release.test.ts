import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../mobile-app", () => ({ ANDROID_APK_URL: "https://github.com/o/r/releases/latest/download/peopleshub.apk" }));
import { latestAndroidRelease, versionCode } from "../mobile-release";

const manifest = {
  versionName: "1.0.7",
  versionCode: 10007,
  apkUrl: "https://github.com/o/r/releases/download/android-v1.0.7/peopleshub.apk",
  sha256: "a".repeat(64),
  size: 47_000_000,
};
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

it("reads version.json next to the APK", async () => {
  fetchMock.mockResolvedValue(Response.json(manifest));
  expect(await latestAndroidRelease()).toEqual({ ...manifest, minVersionCode: 0 });
  expect(String(fetchMock.mock.calls[0][0])).toBe("https://github.com/o/r/releases/latest/download/version.json");
});

it("never requires a version newer than the published one", async () => {
  fetchMock.mockImplementation(async () => Response.json(manifest));
  vi.stubEnv("MOBILE_MIN_VERSION", "1.0.5");
  expect((await latestAndroidRelease())?.minVersionCode).toBe(10005);
  vi.stubEnv("MOBILE_MIN_VERSION", "9.0.0");
  expect((await latestAndroidRelease())?.minVersionCode).toBe(10007);
});

it("is null with no release, a broken manifest or a plain-http APK", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  fetchMock.mockResolvedValueOnce(new Response("Not Found", { status: 404 }));
  expect(await latestAndroidRelease()).toBeNull();
  fetchMock.mockResolvedValueOnce(Response.json({ ...manifest, sha256: "nope" }));
  expect(await latestAndroidRelease()).toBeNull();
  fetchMock.mockResolvedValueOnce(Response.json({ ...manifest, apkUrl: "http://github.com/x.apk" }));
  expect(await latestAndroidRelease()).toBeNull();
});

it("derives version codes like the app build does", () => {
  expect(versionCode("1.2.3")).toBe(10203);
  expect(versionCode(undefined)).toBe(0);
  expect(versionCode("1.2")).toBe(0);
});
