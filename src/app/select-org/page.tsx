import { Suspense } from "react";
import { redirect } from "next/navigation";
import { TaskChooseOrganization } from "@clerk/nextjs";
import { auth, currentUser } from "@clerk/nextjs/server";
import { AuthShell } from "@/app/auth-shell";
import { joinOrganizationsByEmailDomain } from "@/lib/domain-join";
import { ActivateOrganization } from "./activate-organization";

export default async function SelectOrgPage() {
  // A session with the "choose organization" task still pending counts as signed OUT for auth()
  // by default. This page is where that task is completed, so it must see that user; otherwise
  // /select-org -> /sign-in -> (Clerk sends the pending session back) -> /select-org loops.
  if (!(await auth({ treatPendingAsSignedOut: false })).userId) redirect("/sign-in");

  // Someone whose verified email is on a company domain an organization claimed joins it here.
  const user = await currentUser();
  const joined = user ? await joinOrganizationsByEmailDomain(user) : [];

  return (
    <AuthShell>
      {joined.length === 1 ? (
        <ActivateOrganization organizationId={joined[0]} />
      ) : (
        <Suspense>
          <TaskChooseOrganization redirectUrlComplete="/dashboard" />
        </Suspense>
      )}
    </AuthShell>
  );
}
