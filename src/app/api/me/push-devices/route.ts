import { NextResponse } from "next/server";
import { badRequest, readJson, requireSession, route } from "@/lib/authz";
import { registerPushDevice } from "@/lib/push";
import { getRequestIdentity } from "@/lib/request-auth";
import { pushDeviceSchema } from "@/lib/validators";

/** Registers this phone for push notifications; the app repeats it on every start. */
export const POST = route(async (req) => {
  const session = await requireSession();
  const device = pushDeviceSchema.parse(await readJson(req));
  const sessionId = (await getRequestIdentity())?.sessionId;
  if (!sessionId) throw badRequest("Push notifications need a signed-in app session");
  await registerPushDevice({ userId: session.userId, organizationId: session.organizationId, employeeId: session.employeeId, sessionId }, device);
  return NextResponse.json({ ok: true });
});
