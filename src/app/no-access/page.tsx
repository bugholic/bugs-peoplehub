import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { getRequestIdentity } from "@/lib/request-auth";
import { AuthShell } from "@/app/auth-shell";

export default async function NoAccessPage() {
  if (!(await getRequestIdentity())) redirect("/sign-in");
  return (
    <AuthShell>
      <div className="w-full max-w-sm text-center">
        <h2 className="text-3xl font-semibold tracking-tight">No employee record</h2>
        <p className="mt-2 text-foreground/80">
          You&apos;re signed in, but no active employee uses a verified email matching this account. Ask an admin to add you,
          then sign in again.
        </p>
        <SignOutButton className="mt-6 h-11 w-full" />
      </div>
    </AuthShell>
  );
}
