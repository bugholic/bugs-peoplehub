import { NextResponse } from "next/server";
import { route } from "@/lib/authz";
import { latestAndroidRelease } from "@/lib/mobile-release";

/** The newest Android app, for its in-app updater. Public: a blocked version may be signed out. */
export const GET = route(async () => NextResponse.json({ android: await latestAndroidRelease() }));
