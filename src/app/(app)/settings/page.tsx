import { can, requirePagePermission } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { NameList } from "./name-list";
import { BannerUpload } from "./banner-upload";
import { TimeZoneSetting } from "./time-zone-setting";
import { WeekOffSetting } from "./week-off-setting";
import { YearCycleSetting } from "./year-cycle-setting";
import { AiAssistantSetting } from "./ai-assistant";
import { EmailSetting } from "./email-setting";
import { EmailEventsSetting } from "./email-events-setting";
import { CalendarSetting } from "./calendar-setting";

export default async function SettingsPage() {
  const session = await requirePagePermission("org.structure");
  return (
    <>
      <PageHeader title="Organization structure" description="Company branding, time zone, weekly off, year cycle, connections (Google Calendar, email, AI assistants), and the departments and designations your employees are assigned to." />
      <BannerUpload />
      <TimeZoneSetting />
      <WeekOffSetting />
      <YearCycleSetting />
      <CalendarSetting />
      {can(session, "org.email") && (
        <>
          <EmailSetting />
          <EmailEventsSetting />
        </>
      )}
      {can(session, "org.mcp") && <AiAssistantSetting />}
      <div className="grid gap-6 lg:grid-cols-2">
        <NameList title="Departments" endpoint="/api/departments" />
        <NameList title="Designations" endpoint="/api/designations" />
      </div>
    </>
  );
}
