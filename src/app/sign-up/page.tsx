import { AuthShell } from "@/app/auth-shell";
import { SignUpForm } from "@/app/auth-forms";
import { safeNext } from "@/lib/safe-next";
import { googleSignInEnabled } from "@/lib/auth";
import { dbUnscoped } from "@/lib/db";

export default async function SignUpPage({ searchParams }: PageProps<"/sign-up">) {
  const { next, invitation } = await searchParams;
  const invited =
    typeof invitation === "string"
      ? await dbUnscoped.invitation.findFirst({ where: { id: invitation, status: "pending" }, select: { email: true } })
      : null;
  return (
    <AuthShell>
      <SignUpForm next={safeNext(next)} google={googleSignInEnabled()} invitedEmail={invited?.email} />
    </AuthShell>
  );
}
