import { NextResponse } from "next/server";
import { requirePermission, route } from "@/lib/authz";
import { sendTestEmail } from "@/lib/email/settings";

/** Sends a test email to the caller with the sender notifications would use now; records the outcome. */
export const POST = route(async () => {
  const session = await requirePermission("org.email");
  return NextResponse.json(await sendTestEmail(session.employeeId));
});
