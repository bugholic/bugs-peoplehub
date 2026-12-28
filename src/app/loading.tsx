"use client";

import { usePathname } from "next/navigation";
import { LogoLoadingScreen } from "@/components/logo-loader";

// Signed-out routes keep their own screen: the logo loader is only for the signed-in app.
const AUTH_ROUTES = ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/accept-invitation", "/select-org", "/consent", "/no-access", "/membership-inactive"];

/**
 * Root Suspense fallback: while the signed-in layout/page loads on the server, show only the
 * looping logo animation instead of the app shell. Never rendered on the login/auth screens.
 */
export default function Loading() {
  const pathname = usePathname();
  if (AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`))) return null;
  return <LogoLoadingScreen />;
}
