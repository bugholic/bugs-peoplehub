import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/sign-out-button";
import { getRequestIdentity } from "@/lib/request-auth";
import { AuthShell } from "@/app/auth-shell";

/**
 * Shown when the organization's subscription is deactivated or expired, or when provisioning a
 * new member would exceed the plan's employee cap. Kept outside (app) so it renders without a
 * valid session.
 */
export default async function MembershipInactivePage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  if (!(await getRequestIdentity())) redirect("/sign-in");
  const { reason } = await searchParams;
  const limit = reason === "limit";

  return (
    <AuthShell>
      <div className="w-full max-w-sm text-center">
        <h2 className="text-3xl font-semibold tracking-tight">{limit ? "Employee limit reached" : "Membership inactive"}</h2>
        <p className="mt-2 text-foreground/80">
          {limit
            ? "Your organization has reached the number of active employees included in its plan. Ask the platform administrator to upgrade the plan, or deactivate someone who has left."
            : "Your organization's PeopleHub membership is deactivated or has expired. Ask the platform administrator to renew or reactivate it to restore access."}
        </p>
        <SignOutButton className="mt-6 h-11 w-full" />
      </div>
    </AuthShell>
  );
}
