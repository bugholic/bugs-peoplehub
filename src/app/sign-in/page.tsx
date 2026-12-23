import { AuthShell } from "@/app/auth-shell";
import { SignInForm } from "@/app/auth-forms";
import { safeNext } from "@/lib/safe-next";
import { googleSignInEnabled } from "@/lib/auth";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, error } = await searchParams;
  return (
    <AuthShell>
      <SignInForm
        next={safeNext(next)}
        google={googleSignInEnabled()}
        initialError={error ? "Google sign-in didn't work. New accounts need an invitation from your organization." : undefined}
      />
    </AuthShell>
  );
}
