import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { requirePermission, route } from "@/lib/authz";
import { sendTestEmail } from "@/lib/email/settings";

/** Sends a test email to the caller with the sender notifications would use now; records the outcome. */
export const POST = route(async () => {
  const session = await requirePermission("org.email");
  const result = await sendTestEmail(session.employeeId);
  await logActivity(session, { action: "organization.email_tested", summary: "Sent themselves a test email" });
  return NextResponse.json(result);
});
