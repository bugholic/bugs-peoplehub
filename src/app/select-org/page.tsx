import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/app/auth-shell";
import { SignOutButton } from "@/components/sign-out-button";
import { organizationCreationAllowed } from "@/lib/auth";
import { organizationChoices } from "@/lib/organization-choices";
import { getRequestIdentity } from "@/lib/request-auth";
import { ActivateOrganization } from "./activate-organization";
import { ChooseOrganization } from "./choose-organization";

export default async function SelectOrgPage() {
  const identity = await getRequestIdentity();
  if (!identity?.user) redirect("/sign-in");

  const { organizations, invitations, joined } = await organizationChoices(identity.userId, identity.user);
  const only = joined.length === 1 ? joined[0] : organizations.length === 1 && !invitations.length ? organizations[0].id : null;

  return (
    <AuthShell>
      {only ? (
        <ActivateOrganization organizationId={only} />
      ) : (
        <div className="w-full max-w-sm">
          <h2 className="text-3xl font-semibold tracking-tight">Choose an organization</h2>
          <ChooseOrganization organizations={organizations} canCreate={organizationCreationAllowed()} />
          {invitations.map((i) => (
            <p key={i.id} className="mt-4 text-sm">
              <Link className="underline" href={`/accept-invitation/${encodeURIComponent(i.id)}`}>Join {i.organizationName}</Link> (invitation)
            </p>
          ))}
          <SignOutButton className="mt-6 h-11 w-full" />
        </div>
      )}
    </AuthShell>
  );
}
