import { requirePagePermission } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { AddMember } from "../add-member";
import { MembersList } from "../members-list";

export default async function OrganizationPage() {
  const session = await requirePagePermission("org.members");
  return (
    <>
      <PageHeader title="Organization" description="Manage members, invitations and your company email domain." />
      <MembersList canManage={session.role === "ADMIN"} />
      <AddMember canAddAdmin={session.role === "ADMIN"} />
    </>
  );
}
