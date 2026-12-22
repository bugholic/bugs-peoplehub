import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ApiError, route, unauthorized } from "@/lib/authz";
import { forEachOrganization } from "@/lib/jobs/run";
import { autoLogoutAfterShift } from "@/lib/jobs/attendance";

export const maxDuration = 60;

function authorized(header: string | null, secret: string) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Force-logout of sessions still open 6 hours after the shift end (src/lib/jobs/attendance.ts).
 * Meant to run every few minutes (Vercel Hobby only allows daily crons, so the
 * .github/workflows/attendance-auto-logout.yml schedule triggers it), or call it the same way
 * from any scheduler: `Authorization: Bearer $CRON_SECRET`.
 */
export const GET = route(async (req) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new ApiError(503, "CRON_DISABLED", "Set CRON_SECRET to enable scheduled jobs");
  if (!authorized(req.headers.get("authorization"), secret)) throw unauthorized();
  const now = new Date();
  return NextResponse.json({ results: await forEachOrganization("attendance-logout", () => autoLogoutAfterShift(now)) });
});
