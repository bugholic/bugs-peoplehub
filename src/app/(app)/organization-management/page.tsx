import { requirePagePermission } from "@/lib/authz";
import { PageHeader } from "@/components/ui";
import { OrgProfileForm } from "./org-profile-form";
import { BannerUpload } from "./banner-upload";
import { TimeZoneSetting } from "./time-zone-setting";
import { WeekOffSetting } from "./week-off-setting";
import { YearCycleSetting } from "./year-cycle-setting";
import { NameList } from "./name-list";

export default async function OrganizationManagementPage() {
  const session = await requirePagePermission("org.structure");
  const settings = (
    <>
      <BannerUpload />
      <TimeZoneSetting />
      <WeekOffSetting />
      <YearCycleSetting />
      <div className="grid gap-6 lg:grid-cols-2">
        <NameList title="Departments" endpoint="/api/departments" />
        <NameList title="Designations" endpoint="/api/designations" />
      </div>
    </>
  );
  return (
    <>
      <PageHeader title="Organization management" description="Your organization's details, branding, time zone, weekly off, year cycle, and the departments and designations your employees are assigned to." />
      {session.role === "ADMIN" ? <OrgProfileForm plan={session.plan.planName}>{settings}</OrgProfileForm> : settings}
    </>
  );
}
