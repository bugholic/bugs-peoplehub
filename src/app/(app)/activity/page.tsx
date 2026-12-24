import { redirect } from "next/navigation";
import { requirePageSession } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { ActivityList } from "./activity-list";

export default async function ActivityPage() {
  const session = await requirePageSession();
  // Org admins only: it shows what everyone in the organization did.
  if (session.role !== "ADMIN") redirect("/dashboard");
  return (
    <>
      <PageHeader title="Activity log" description="Everything people, AI assistants and automatic jobs have done in your organization. Entries can't be edited or deleted." />
      <ActivityList />
    </>
  );
}
