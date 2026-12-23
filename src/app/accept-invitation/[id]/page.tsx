import Link from "next/link";
import { AuthShell } from "@/app/auth-shell";
import { Alert, Button } from "@/components/ui";
import { SignOutButton } from "@/components/sign-out-button";
import { dbUnscoped } from "@/lib/db";
import { getRequestIdentity } from "@/lib/request-auth";
import { AcceptInvitation } from "./accept";

export default async function AcceptInvitationPage({ params }: PageProps<"/accept-invitation/[id]">) {
  const { id } = await params;
  const [invitation, identity] = await Promise.all([
    dbUnscoped.invitation.findFirst({
      where: { id, status: "pending", expiresAt: { gt: new Date() } },
      select: { email: true, organizationId: true, organization: { select: { name: true } } },
    }),
    getRequestIdentity(),
  ]);
  const user = identity?.source === "web" ? identity.user : null;
  const here = `/accept-invitation/${encodeURIComponent(id)}`;
  const wrongAccount = invitation && user && user.email.toLowerCase() !== invitation.email.toLowerCase();

  return (
    <AuthShell>
      <div className="w-full max-w-sm text-center">
        {!invitation ? (
          <>
            <Alert>This invitation is no longer valid. Ask your organization admin to send a new one.</Alert>
            <Link className="mt-4 inline-block text-sm underline" href="/dashboard">Go to PeopleHub</Link>
          </>
        ) : (
          <>
            <h2 className="text-3xl font-semibold tracking-tight">Join {invitation.organization.name}</h2>
            <p className="mt-2 text-foreground/80">This invitation is for {invitation.email}.</p>
            {!user ? (
              <div className="mt-6 grid gap-3">
                <Button asChild className="h-11">
                  <Link href={`/sign-up?invitation=${encodeURIComponent(id)}&next=${encodeURIComponent(here)}`}>Create an account</Link>
                </Button>
                <Button asChild variant="secondary" className="h-11">
                  <Link href={`/sign-in?next=${encodeURIComponent(here)}`}>I already have an account</Link>
                </Button>
              </div>
            ) : wrongAccount ? (
              <>
                <p className="mt-4 text-sm">You&apos;re signed in as {user.email}. Sign out, then open the invitation link again.</p>
                <SignOutButton className="mt-6 h-11 w-full" />
              </>
            ) : (
              <AcceptInvitation invitationId={id} />
            )}
          </>
        )}
      </div>
    </AuthShell>
  );
}
