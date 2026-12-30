"use client";

import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { useEffect, useState } from "react";
import {
  CircleCheck,
  CircleX,
  Clock,
  LogIn,
  LogOut,
  Network,
  Palmtree,
  PartyPopper,
  Pin,
  Timer,
  Users,
} from "lucide-react";
import { Alert, Avatar, Button } from "@/components/ui";
import { formatDuration, formatMinutes, formatTime, parseIsoDate } from "@/lib/dates";
import { WORK_MODE_LABEL, type PunchAction } from "@/lib/punch";
import { DeskScene } from "@/components/office-scene";
import { useLiveWorkMode } from "@/hooks/use-live-work-mode";
import type { MeEmployee } from "./profile-card";
import { CalendarCard, useCalendarFeed } from "./calendar-card";
import { PoliciesCard, type Policy } from "./policies-card";

const DEFAULT_WORKDAY_MINUTES = 9 * 60;

type MobileShift = { name: string; startTime: string; endTime: string; minutes: number; endsAt: string };
type MobileMe = { session: { name: string }; employee: MeEmployee | null; shift: MobileShift | null; organization?: { bannerUrl: string | null } };
type MobileToday = {
  checkIn: string | null;
  checkOut: string | null;
  workedMinutes: number;
  workMode: "OFFICE" | "REMOTE" | null;
  openSince: string | null;
  sessions: { id: string }[];
  remoteStatus: "PENDING" | "APPROVED" | "REJECTED" | null;
} | null;
type AttendanceSummary = { present: number; absent: number; leave: number; workedMinutes: number };
type MobileMember = { id: string; name: string; photoUrl: string | null; designation: string | null; status: "IN" | "OUT" | "NOT_IN"; since: string | null };
type MobileDepartment = { department: { id: string; name: string } | null; members: MobileMember[] } | null;
type MobileReports = { members: MobileMember[]; manager?: MobileMember | null } | null;
type MobileHoliday = { id: string; date: string; name: string };
type MobileBalance = { leaveTypeId: string; code: string; name: string; unlimited: boolean; granted: number; available: number };

type Calendar = ReturnType<typeof useCalendarFeed>;

export function MobileHome({
  me,
  today,
  summary,
  department,
  reports,
  holidays,
  balances,
  policies,
  canManagePolicies,
  onPoliciesChanged,
  calendar,
  busy,
  notice,
  error,
  onPunch,
  onShowCalendar,
  has,
}: {
  me: MobileMe | null;
  today: MobileToday;
  summary: AttendanceSummary | null;
  department: MobileDepartment;
  reports: MobileReports;
  holidays: MobileHoliday[];
  balances: MobileBalance[] | null;
  policies: Policy[];
  canManagePolicies: boolean;
  onPoliciesChanged: () => Promise<void>;
  calendar: Calendar;
  busy: string | null;
  notice: string | null;
  error: string | null;
  onPunch: (action: PunchAction) => void;
  onShowCalendar: () => void;
  has: (module: string) => boolean;
}) {
  const { data: organization } = authClient.useActiveOrganization();
  const employee = me?.employee ?? null;
  const name = employee ? `${employee.firstName} ${employee.lastName}`.trim() : (me?.session.name ?? "there");
  const first = name.split(" ")[0] || "there";
  const subtitle = employee
    ? [employee.designation?.name, employee.department?.name, employee.empCode].filter(Boolean)
    : [];
  const hasAttendance = has("attendance");
  const hasLeave = has("leave");
  const liveWorkMode = useLiveWorkMode(hasAttendance);

  const team = (() => {
    const merge = (...lists: MobileMember[][]) =>
      lists.flat().filter((member, index, all) => all.findIndex((m) => m.id === member.id) === index);
    const manager = reports?.manager ? [reports.manager] : [];
    const mine = reports?.members ?? [];
    if (mine.length > 0) {
      return {
        members: merge(mine, manager),
        title: "My team",
        subtitle: manager.length ? "Your direct reports and manager, right now" : "Your direct reports, right now",
      };
    }
    const dept = department;
    return {
      members: merge(dept?.members ?? [], manager),
      title: dept?.department?.name ?? "Your team",
      subtitle: manager.length
        ? dept?.department
          ? "Your department and manager, right now"
          : "Your reporting manager, right now"
        : "Your department, right now",
    };
  })();

  const upcoming = holidays.slice(0, 3);

  return (
    <div className="-mx-4 -mt-6 min-h-[calc(100dvh-3.5rem)] bg-[#f8f9fc] sm:-mx-6 md:hidden dark:bg-[#0b0c11]">
      {/* Fixed hero: company banner behind a scrim, greeting at the bottom. */}
      <div className="relative h-60 overflow-hidden bg-night">
        {me?.organization?.bannerUrl && (
          // Same-origin auth-checked route, so next/image's optimizer can't fetch it.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={me.organization.bannerUrl} alt="" className="absolute inset-0 size-full object-cover" />
        )}
        <div className="absolute inset-0 bg-[rgba(5,5,13,0.54)]" />
        <div className="relative flex h-full flex-col px-4 pb-10 pt-4">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 flex-1 truncate text-xs font-medium uppercase tracking-[0.14em] text-white/85">
              {organization?.name ?? "PeopleHub"}
            </p>
            {employee && (
              <Link href={`/employees/${employee.id}`} aria-label="My profile">
                <Avatar name={name} photoUrl={employee.photoUrl} size="lg" className="size-12 ring-2 ring-white/25" />
              </Link>
            )}
          </div>
          <div className="mt-auto">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-white/70">{greeting()}</p>
            <h1 className="truncate text-3xl font-semibold tracking-tight text-white">Hi, {first}</h1>
            {subtitle.length > 0 && (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-white/75">
                {subtitle.map((item, index) => (
                  <span key={item} className="inline-flex items-center gap-2">
                    {index > 0 && <span aria-hidden className="text-white/40">·</span>}
                    {item}
                  </span>
                ))}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Rounded sheet that slides up over the banner. */}
      <div className="-mt-8 rounded-t-[4px] bg-[#f8f9fc] px-4 pb-10 pt-2 dark:bg-[#0b0c11]">
        <div className="mx-auto mb-3 h-1 w-11 rounded-full bg-border" />

        {error && (
          <div className="mb-4">
            <Alert>{error}</Alert>
          </div>
        )}

        {!employee ? (
          <MobileCard>
            <p className="text-sm font-semibold text-foreground">No employee record yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Your account is signed in, but PeopleHub could not match it to an employee. Ask an admin to add your email to the directory, then refresh.
            </p>
          </MobileCard>
        ) : (
          <>
              {hasAttendance && (
                <PunchCard
                  today={today}
                  shift={me?.shift ?? null}
                  busy={busy}
                  notice={notice}
                  liveWorkMode={liveWorkMode}
                  onPunch={onPunch}
                />
              )}

            {(hasAttendance || hasLeave) && (
              <>
                <SectionTitle
                  action={
                    <Link href="/org-chart" className="text-xs font-semibold text-accent-foreground">
                      View all
                    </Link>
                  }
                >
                  {team.title}
                </SectionTitle>
                <TeamCard title={team.title} subtitle={team.subtitle} members={team.members} />
              </>
            )}

            <SectionTitle>Quick actions</SectionTitle>
            <div className="grid grid-cols-2 gap-3">
              {hasLeave && <QuickAction href="/leave" icon={<Palmtree size={20} />} label="Apply leave" />}
              {hasAttendance && <QuickAction href="/attendance" icon={<Clock size={20} />} label="Regularize" />}
              {has("employees") && <QuickAction href="/employees" icon={<Users size={20} />} label="Directory" />}
              {has("org_chart") && <QuickAction href="/org-chart" icon={<Network size={20} />} label="Org chart" />}
            </div>

            {hasAttendance && summary && (
              <>
                <SectionTitle>This month</SectionTitle>
                <div className="grid grid-cols-2 gap-3">
                  <StatTile label="Present" value={String(summary.present)} icon={<CircleCheck size={18} />} tone="green" />
                  <StatTile label="Absent" value={String(summary.absent)} icon={<CircleX size={18} />} tone="rose" />
                  <StatTile label="Leave" value={String(summary.leave)} icon={<Palmtree size={18} />} tone="brand" />
                  <StatTile label="Worked" value={formatMinutes(summary.workedMinutes)} icon={<Timer size={18} />} tone="amber" />
                </div>
              </>
            )}

            {calendar.feed && calendar.feed.status === "declined" ? (
              <>
                <SectionTitle>Upcoming events</SectionTitle>
                <MobileCard>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-foreground">Your calendar is hidden</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">Show your Google Calendar meetings here.</p>
                    </div>
                    <Button size="sm" variant="secondary" onClick={onShowCalendar}>
                      Show
                    </Button>
                  </div>
                </MobileCard>
              </>
            ) : (
              <CalendarCard calendar={calendar} className="mt-6 rounded-[4px] p-5 sm:p-6" />
            )}

            {hasLeave && balances && (
              <>
                <SectionTitle
                  action={
                    <Link href="/leave" className="text-xs font-semibold text-accent-foreground">
                      All balances
                    </Link>
                  }
                >
                  Leave balances
                </SectionTitle>
                {balances.length === 0 ? (
                  <MobileCard>
                    <p className="text-xs text-muted-foreground">No leave types configured yet.</p>
                  </MobileCard>
                ) : (
                  <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                    {balances.map((balance) => (
                      <div key={balance.leaveTypeId} className="w-[148px] shrink-0 rounded-[4px] border border-border bg-card p-4">
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-foreground">{balance.code}</span>
                          <span className="text-2xl font-semibold leading-none text-foreground">{balance.available}</span>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{balance.name}</p>
                        <p className="mt-0.5 text-[11px] text-muted-foreground/80">
                          {balance.unlimited ? "Unlimited" : `of ${balance.granted} days`}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {hasLeave && (
              <>
                <SectionTitle
                  action={
                    <Link href="/leave" className="text-xs font-semibold text-accent-foreground">
                      Calendar
                    </Link>
                  }
                >
                  Upcoming holidays
                </SectionTitle>
                <MobileCard padded={false}>
                  {upcoming.length === 0 ? (
                    <p className="p-4 text-xs text-muted-foreground">No holidays left this year.</p>
                  ) : (
                    upcoming.map((holiday, index) => {
                      const d = parseIsoDate(holiday.date);
                      return (
                        <div key={holiday.id}>
                          {index > 0 && <div className="ml-4 h-px bg-border" />}
                          <div className="flex items-center gap-3 p-4">
                            <span className="flex min-w-14 shrink-0 items-center justify-center rounded-[4px] bg-muted px-2 py-1.5 text-[11px] font-semibold text-muted-foreground">
                              {d.toLocaleString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" })}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-medium text-foreground">{holiday.name}</p>
                              <p className="mt-0.5 text-[11px] text-muted-foreground">
                                {d.toLocaleString("en-GB", { weekday: "long", timeZone: "UTC" })}
                              </p>
                            </div>
                            <PartyPopper size={18} className="shrink-0 text-muted-foreground" />
                          </div>
                        </div>
                      );
                    })
                  )}
                </MobileCard>
              </>
            )}

            <SectionTitle>Policies</SectionTitle>
            <PoliciesCard
              variant="mobile"
              policies={policies}
              canManage={canManagePolicies}
              onChanged={onPoliciesChanged}
            />
          </>
        )}
      </div>
    </div>
  );
}

function PunchCard({
  today,
  shift,
  busy,
  notice,
  liveWorkMode,
  onPunch,
}: {
  today: MobileToday;
  shift: MobileShift | null;
  busy: string | null;
  notice: string | null;
  liveWorkMode: "OFFICE" | "REMOTE" | null;
  onPunch: (action: PunchAction) => void;
}) {
  const onTheClock = !!today?.openSince;
  const workMode = liveWorkMode ?? today?.workMode ?? null;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), onTheClock ? 1_000 : 15_000);
    return () => clearInterval(t);
  }, [onTheClock]);

  const checkedOut = !onTheClock && !!today?.checkOut;
  const openSeconds = onTheClock ? Math.max(0, Math.floor((now.getTime() - new Date(today!.openSince!).getTime()) / 1000)) : 0;
  const workedSeconds = (today?.workedMinutes ?? 0) * 60 + openSeconds;
  const workdayMinutes = shift?.minutes ?? DEFAULT_WORKDAY_MINUTES;
  const pct = Math.min(1, workedSeconds / (workdayMinutes * 60));
  const primary = onTheClock ? "Check out" : checkedOut ? "Check in again" : "Check in";
  const pendingBusy = busy === "check-in" || busy === "check-out";
  const shiftComplete = workedSeconds >= workdayMinutes * 60;
  const buttonTone = onTheClock
    ? shiftComplete
      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
      : "border-rose-500/40 bg-rose-500/15 text-rose-700 hover:bg-rose-500/25 dark:text-rose-300"
    : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20";

  return (
    <div className="relative overflow-hidden rounded-[4px] border border-white/60 bg-white/50 p-5 text-foreground shadow-sm backdrop-blur-xl dark:border-white/10 dark:bg-white/5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-foreground/20 px-2.5 py-1 text-xs font-medium text-foreground/80">
          <Clock size={14} />
          {onTheClock ? "On the clock" : checkedOut ? "Day closed" : "Not checked in"}
        </span>
          {workMode && (
            <span
              className={
                workMode === "OFFICE"
                  ? "inline-flex items-center gap-1 rounded-full border border-emerald-600/20 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-300"
                  : "inline-flex items-center gap-1 rounded-full bg-foreground/10 px-2.5 py-1 text-[11px] font-semibold text-foreground/75"
              }
            >
              <Pin size={12} />
              {WORK_MODE_LABEL[workMode]}
            </span>
          )}
      </div>

      <p className="mt-4 text-xs font-medium text-muted-foreground">{onTheClock ? "Working for" : "Worked today"}</p>
      <p className="mt-0.5 truncate text-4xl font-semibold tabular-nums tracking-tight text-foreground">
        {onTheClock ? formatDuration(workedSeconds) : formatMinutes(today?.workedMinutes ?? 0)}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {today?.checkIn ? `In ${formatTime(new Date(today.checkIn))}` : "No punch yet"}
        {today?.checkOut ? `  ·  Out ${formatTime(new Date(today.checkOut))}` : ""}
      </p>

      <div className="mt-3 space-y-1.5">
        <div className="h-1.5 overflow-hidden rounded-full bg-foreground/10">
          <div className="h-full rounded-full bg-foreground/55 transition-[width] duration-700" style={{ width: `${pct * 100}%` }} />
        </div>
        <p className="text-[11px] font-medium text-muted-foreground">
          {shift ? `${shift.name} ${shift.startTime}–${shift.endTime}` : "No shift set"}
        </p>
      </div>

      <DeskScene seated={onTheClock} className="mx-auto mt-4 block h-28 w-full" />

      <Button
        size="lg"
        disabled={pendingBusy}
        onClick={() => onPunch(onTheClock ? "check-out" : "check-in")}
        className={`mt-5 h-12 w-full rounded-[4px] border shadow-sm backdrop-blur-xl ${buttonTone}`}
      >
        {onTheClock ? <LogOut size={17} /> : <LogIn size={17} />}
        {pendingBusy ? "Locating…" : primary}
      </Button>

      {(notice || today?.remoteStatus) && (
        <p className="mt-2.5 text-xs text-muted-foreground">
          {notice ?? (today!.remoteStatus === "PENDING" ? "Today's remote work request is waiting for HR." : `HR ${today!.remoteStatus!.toLowerCase()} today's remote work.`)}
        </p>
      )}

    </div>
  );
}

function MobileCard({ children, padded = true }: { children: React.ReactNode; padded?: boolean }) {
  return <div className={`rounded-[4px] border border-border bg-card ${padded ? "p-4" : ""}`}>{children}</div>;
}

function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 mt-6 flex items-center justify-between gap-3">
      <h2 className="text-base font-semibold text-foreground">{children}</h2>
      {action}
    </div>
  );
}

function QuickAction({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <Link href={href} className="rounded-[4px] border border-border bg-card p-4 transition-colors active:bg-muted">
      <span className="flex size-10 items-center justify-center rounded-[4px] bg-muted text-accent-foreground">{icon}</span>
      <span className="mt-2.5 block text-sm font-semibold text-foreground">{label}</span>
    </Link>
  );
}

const STAT_TONES = {
  brand: "bg-accent text-accent-foreground",
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-400/10 dark:text-amber-300",
  rose: "bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300",
} as const;

function StatTile({ label, value, icon, tone }: { label: string; value: string; icon: React.ReactNode; tone: keyof typeof STAT_TONES }) {
  return (
    <div className="flex items-center gap-3 rounded-[4px] border border-border bg-card p-4">
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-[4px] ${STAT_TONES[tone]}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-2xl font-semibold leading-none text-foreground">{value}</p>
        <p className="mt-1.5 truncate text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

const PRESENCE: Record<MobileMember["status"], { label: string; dot: string }> = {
  IN: { label: "Checked in", dot: "bg-emerald-500" },
  OUT: { label: "Checked out", dot: "bg-amber-500" },
  NOT_IN: { label: "Not in yet", dot: "bg-muted-foreground/40" },
};

function TeamCard({ title, subtitle, members }: { title: string; subtitle: string; members: MobileMember[] }) {
  const inCount = members.filter((m) => m.status === "IN").length;
  return (
    <div className="overflow-hidden rounded-[4px] border border-border bg-card">
      <div className="flex items-start gap-3 p-4 pb-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
        {members.length > 0 && (
          <span className="shrink-0 text-[11px] font-semibold text-accent-foreground">
            {inCount} of {members.length} in
          </span>
        )}
      </div>
      {members.length === 0 ? (
        <p className="px-4 pb-4 text-xs text-muted-foreground">No one else here yet.</p>
      ) : (
        <ul className="max-h-80 divide-y divide-border overflow-y-auto">
          {members.map((m) => {
            const tone = PRESENCE[m.status];
            return (
              <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                <Avatar name={m.name} photoUrl={m.photoUrl} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{m.name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">{m.designation ?? tone.label}</p>
                </div>
                <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <span className={`size-1.5 rounded-full ${tone.dot}`} />
                  {m.status === "IN" && m.since ? formatTime(new Date(m.since)) : tone.label}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}
