import Link from "next/link";
import { Avatar, Card } from "@/components/ui";
import { BriefcaseIcon, MailIcon, OrgIcon, PinIcon } from "@/components/icons";
import { formatDate } from "@/lib/dates";

export type MeEmployee = {
  id: string;
  empCode: string;
  firstName: string;
  lastName: string;
  email: string;
  photoUrl: string | null;
  joinDate: string;
  department: { name: string } | null;
  designation: { name: string } | null;
  location: { name: string } | null;
  reportingManager: { id: string; name: string; email: string; photoUrl: string | null; designation: string | null } | null;
  directReports: number;
};

/** Basic info on the home screen: who you are and who you report to. */
export function ProfileCard({ employee, action }: { employee: MeEmployee; action?: React.ReactNode }) {
  const name = `${employee.firstName} ${employee.lastName}`.trim();
  const manager = employee.reportingManager;
  return (
    <Card className="lg:col-span-3">
      <div className="flex flex-col gap-5 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Avatar name={name} photoUrl={employee.photoUrl} size="lg" />
          <div className="min-w-0">
            <Link href={`/employees/${employee.id}`} className="block truncate text-lg font-semibold text-foreground hover:text-accent-foreground">
              {name}
            </Link>
            <p className="truncate text-sm text-muted-foreground">
              {[employee.designation?.name, employee.department?.name].filter(Boolean).join(" · ") || "No designation yet"}
            </p>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><BriefcaseIcon size={13} />{employee.empCode}</span>
              <span className="inline-flex items-center gap-1.5"><MailIcon size={13} />{employee.email}</span>
              {employee.location && <span className="inline-flex items-center gap-1.5"><PinIcon size={13} />{employee.location.name}</span>}
              <span>Joined {formatDate(employee.joinDate)}</span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center md:border-l md:border-border md:pl-5">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Reporting manager</p>
            {manager ? (
              <Link href={`/employees/${manager.id}`} className="mt-1.5 flex items-center gap-2.5 rounded-lg hover:text-accent-foreground">
                <Avatar name={manager.name} photoUrl={manager.photoUrl} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{manager.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{manager.designation ?? manager.email}</span>
                </span>
              </Link>
            ) : (
              <p className="mt-1.5 text-sm text-muted-foreground">Not assigned</p>
            )}
          </div>
          {employee.directReports > 0 && (
            <Link href="/org-chart" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent-foreground hover:underline sm:ml-4">
              <OrgIcon size={14} />
              {employee.directReports} direct {employee.directReports === 1 ? "report" : "reports"}
            </Link>
          )}
          {action}
        </div>
      </div>
    </Card>
  );
}
