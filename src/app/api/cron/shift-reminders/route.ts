import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ApiError, route, unauthorized } from "@/lib/authz";
import { forEachOrganization } from "@/lib/jobs/run";
import { sendShiftReminders } from "@/lib/jobs/shift-reminders";

export const maxDuration = 60;

function authorized(header: string | null, secret: string) {
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Shift start/end reminders (src/lib/jobs/shift-reminders.ts), 30 minutes ahead of each.
 * Scheduled every 5 minutes by Vercel Cron (vercel.json; sub-daily schedules need a Pro plan),
 * or call it the same way from any scheduler: `Authorization: Bearer $CRON_SECRET`.
 */
export const GET = route(async (req) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new ApiError(503, "CRON_DISABLED", "Set CRON_SECRET to enable scheduled jobs");
  if (!authorized(req.headers.get("authorization"), secret)) throw unauthorized();
  const now = new Date();
  return NextResponse.json({ results: await forEachOrganization("shift-reminders", () => sendShiftReminders(now)) });
});
