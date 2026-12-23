import { can, requirePagePermission } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { CalendarSetting } from "./calendar-setting";
import { EmailSetting } from "./email-setting";
import { EmailEventsSetting } from "./email-events-setting";
import { AiAssistantSetting } from "./ai-assistant";

export default async function ConfigurePeopleHubPage() {
  const session = await requirePagePermission("org.structure");
  return (
    <>
      <PageHeader title="Configure PeoplesHub" description="App-level settings for this organization: Google Calendar, email notifications, which actions send email, and the AI assistant (MCP) connection." />
      <CalendarSetting />
      {can(session, "org.email") && (
        <>
          <EmailSetting />
          <EmailEventsSetting />
        </>
      )}
      {can(session, "org.mcp") && <AiAssistantSetting />}
    </>
  );
}
