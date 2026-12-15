import { requirePlatformAdminPage } from "@/lib/platform-auth";
import { PageHeader } from "@/components/ui";
import { PlatformConsole } from "./platform-console";

export default async function PlatformPage() {
  await requirePlatformAdminPage();
  return (
    <>
      <PageHeader
        title="Platform console"
        description="Manage every organization's paid membership: activate, renew, extend or deactivate plans, and control which modules each plan includes."
      />
      <PlatformConsole />
    </>
  );
}
