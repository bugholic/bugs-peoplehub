import { redirect } from "next/navigation";
import { requirePageSession } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { OrgProfileForm } from "./org-profile-form";

export default async function OrganizationManagementPage() {
  const session = await requirePageSession();
  if (session.role !== "ADMIN") redirect("/dashboard");
  return (
    <>
      <PageHeader title="Organization management" description="View and edit your organization's details. Only admins can change these." />
      <OrgProfileForm plan={session.plan.planName} />
    </>
  );
}
