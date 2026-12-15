import { requirePagePermission } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { AddMember } from "../add-member";

export default async function OrganizationPage() {
  const session = await requirePagePermission("org.members");
  return (
    <>
      <PageHeader title="Organization" description="Set your company email domain and add people to your organization." />
      <AddMember canAddAdmin={session.role === "ADMIN"} />
    </>
  );
}
