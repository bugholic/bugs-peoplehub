import { NextResponse } from "next/server";
import { z } from "zod";
import { readJson, requireSession, route } from "@/lib/authz";
import { calendarFeed, setCalendarOptIn } from "@/lib/calendar";

const body = z.object({ enabled: z.boolean() });

/**
 * Records the person's answer to "show my calendar on the home screen?". `enabled: true`
 * only records consent; the client then asks Google for the scope via Clerk when the
 * returned feed says `needs_permission`. `enabled: false` hides the card and stops all
 * calendar reads (Google access itself can be revoked from the Google account).
 */
export const PUT = route(async (req) => {
  const session = await requireSession();
  const { enabled } = body.parse(await readJson(req));
  await setCalendarOptIn(session.employeeId, enabled);
  return NextResponse.json(await calendarFeed(session));
});
