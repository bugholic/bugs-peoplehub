import { NextResponse } from "next/server";
import { requireSession, route } from "@/lib/authz";
import { calendarFeed } from "@/lib/calendar";

/** The signed-in person's upcoming events for the home screen (see src/lib/calendar.ts). Own calendar only. */
export const GET = route(async () => {
  const session = await requireSession();
  return NextResponse.json(await calendarFeed(session), { headers: { "Cache-Control": "private, no-store" } });
});
