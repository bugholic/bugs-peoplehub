import { redirect } from "next/navigation";
import { AuthShell } from "@/app/auth-shell";
import { dbUnscoped } from "@/lib/db";
import { getRequestIdentity } from "@/lib/request-auth";
import { ConsentForm } from "./consent-form";

/** OAuth consent: an MCP client (AI assistant) asks to act as the signed-in user. */
export default async function ConsentPage({ searchParams }: PageProps<"/consent">) {
  const identity = await getRequestIdentity();
  if (!identity) redirect("/sign-in");
  const { client_id: clientId, redirect_uri: redirectUri } = await searchParams;
  const client =
    typeof clientId === "string" ? await dbUnscoped.oauthClient.findUnique({ where: { clientId }, select: { name: true } }) : null;
  // Client names are self-declared at registration, so also show where access is being sent.
  let destination: string | null = null;
  if (typeof redirectUri === "string" && URL.canParse(redirectUri)) destination = new URL(redirectUri).host || redirectUri;

  return (
    <AuthShell>
      <div className="w-full max-w-sm text-center">
        <h2 className="text-3xl font-semibold tracking-tight">Allow access?</h2>
        <p className="mt-2 text-foreground/80">
          <strong>{client?.name || "An application"}</strong>
          {destination && <> ({destination})</>} wants to use PeopleHub as {identity.user?.email}, with your permissions.
        </p>
        <ConsentForm />
      </div>
    </AuthShell>
  );
}
