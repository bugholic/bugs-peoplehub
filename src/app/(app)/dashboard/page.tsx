"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, errorMessage, getSnapshot, setSnapshot } from "@/lib/api-client";
import { Alert, Avatar, Button, Card, CardTitle, PageHeader } from "@/components/ui";
import { CheckIcon, LogInIcon, LogOutIcon, PinIcon, XIcon } from "@/components/icons";
import { displayTimeZone, formatDate, formatDuration, formatMinutes, formatTime, parseIsoDate, todayIso } from "@/lib/dates";
import { cycleYearOf } from "@/lib/year-cycle";
import { ANDROID_APK_URL } from "@/lib/mobile-app";
import { punch as punchWithLocation, punchMessage, WORK_MODE_LABEL, type PunchAction, type PunchLog } from "@/lib/punch";
import { CalendarIcon, DownloadIcon } from "@/components/icons";
import { ProfileCard, type MeEmployee } from "./profile-card";
import { CalendarCard, useCalendarFeed } from "./calendar-card";
import { PoliciesCard, type Policy } from "./policies-card";
import { MobileHome } from "./mobile-home";
import { useLiveWorkMode } from "@/hooks/use-live-work-mode";
import { useIsMobile } from "@/hooks/use-mobile";
import { LogoLoadingScreen } from "@/components/logo-loader";
import { DeskScene } from "@/components/office-scene";

type MeShift = { name: string; startTime: string; endTime: string; minutes: number; endsAt: string };
type Me = {
  session: { name: string; permissions: string[]; plan: { modules: string[] } };
  employee: MeEmployee | null;
  shift: MeShift | null;
  organization?: { bannerUrl: string | null; timeZone: string };
};
type AttendanceDay = Omit<PunchLog, "remoteRequest"> & {
  status: string;
  remoteStatus: "PENDING" | "APPROVED" | "REJECTED" | null;
};
type AttendanceSummary = { present: number; absent: number; leave: number; workedMinutes: number };
type AttendanceToday = AttendanceDay | null;
type LeaveBalance = { leaveTypeId: string; code: string; name: string; unlimited: boolean; granted: number; available: number };
type DepartmentMember = { id: string; name: string; photoUrl: string | null; designation: string | null; status: "IN" | "OUT" | "NOT_IN"; since: string | null };
type DepartmentStatus = { department: { id: string; name: string } | null; members: DepartmentMember[] };
type ReportsStatus = { members: DepartmentMember[]; manager?: DepartmentMember | null };
type Holiday = { id: string; date: string; name: string };
type LeaveRequest = {
  id: string;
  employee: { name: string; empCode: string };
  leaveType: { name: string };
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
};
type Regularization = { id: string; employee: { name: string; empCode: string }; date: string; checkIn: string; checkOut: string; reason: string };
type RemoteRequest = { id: string; employee: { id: string; name: string }; date: string; checkIn: string; checkOut: string; workedMinutes: number };

// Fills the progress ring when the organization has no shifts set up.
const DEFAULT_WORKDAY_MINUTES = 9 * 60;

/** Corner glow and status dot per state of the day. */
const DAY_TONE = {
  idle: { glow: "bg-primary/35", dot: "bg-white/30" },
  working: { glow: "bg-emerald-500/40", dot: "animate-pulse bg-emerald-400" },
  paused: { glow: "bg-amber-400/40", dot: "bg-amber-400" },
  done: { glow: "bg-rose-500/40", dot: "bg-rose-400" },
} as const;

type DashboardSnapshot = {
  me: Me;
  today: AttendanceToday;
  summary: AttendanceSummary | null;
  department: DepartmentStatus | null;
  reports: ReportsStatus | null;
  holidays: Holiday[];
  balances: LeaveBalance[] | null;
  pendingLeave: LeaveRequest[];
  pendingReg: Regularization[];
  pendingRemote: RemoteRequest[];
  policies: Policy[];
};
const SNAPSHOT_KEY = "dashboard";

export default function DashboardPage() {
  // Last-known data from a previous visit (stale-while-revalidate): render it immediately, refresh behind it.
  const [snap] = useState(() => getSnapshot<DashboardSnapshot>(SNAPSHOT_KEY));
  const [me, setMe] = useState<Me | null>(snap?.me ?? null);
  const [today, setToday] = useState<AttendanceToday>(snap?.today ?? null);
  const [summary, setSummary] = useState<AttendanceSummary | null>(snap?.summary ?? null);
  const [department, setDepartment] = useState<DepartmentStatus | null>(snap?.department ?? null);
  const [reports, setReports] = useState<ReportsStatus | null>(snap?.reports ?? null);
  const [holidays, setHolidays] = useState<Holiday[]>(snap?.holidays ?? []);
  const [balances, setBalances] = useState<LeaveBalance[] | null>(snap?.balances ?? null);
  const [pendingLeave, setPendingLeave] = useState<LeaveRequest[]>(snap?.pendingLeave ?? []);
  const [pendingReg, setPendingReg] = useState<Regularization[]>(snap?.pendingReg ?? []);
  const [pendingRemote, setPendingRemote] = useState<RemoteRequest[]>(snap?.pendingRemote ?? []);
  const [policies, setPolicies] = useState<Policy[]>(snap?.policies ?? []);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(!snap);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const calendar = useCalendarFeed();
  const isMobile = useIsMobile();

  const load = useCallback(async () => {
    setError(null);
    try {
      const meRes = await apiFetch<Me>("/api/me");
      setMe(meRes);
      const month = todayIso().slice(0, 7);
      // The organization's year cycle (Settings → Year cycle), e.g. 2026 = Apr 2026 – Mar 2027.
      const year = cycleYearOf(todayIso());
      const can = (p: string) => meRes.session.permissions.includes(p);
      const modules = new Set(meRes.session.plan.modules);
      const has = (m: string) => modules.has(m);
      const leaveApprover = can("leave.approve_team") || can("leave.approve_all");
      const regApprover = can("attendance.approve_team") || can("attendance.approve_all");
      const isHr = can("attendance.remote_approve");

      // Direct reports plus the signed-in person's reporting manager, one level each way.
      const [attendance, dept, reportsRes, hol, leaveBalances, leaveReqs, regReqs, remoteReqs, policiesRes] = await Promise.all([
        has("attendance")
          ? apiFetch<{ days: AttendanceDay[]; summary: AttendanceSummary }>(`/api/attendance?month=${month}`)
          : Promise.resolve({ days: [], summary: null }),
        has("attendance") ? apiFetch<DepartmentStatus>("/api/attendance/department", { cache: "no-store" }) : Promise.resolve(null),
        has("attendance") ? apiFetch<ReportsStatus>("/api/attendance/reports", { cache: "no-store" }) : Promise.resolve(null),
        has("leave") || has("attendance") ? apiFetch<{ items: Holiday[] }>(`/api/holidays?year=${year}`) : Promise.resolve({ items: [] }),
        has("leave") ? apiFetch<{ balances: LeaveBalance[] }>(`/api/leave/balances?year=${year}`) : Promise.resolve(null),
        has("leave") && leaveApprover ? apiFetch<{ items: LeaveRequest[] }>("/api/leave/requests?scope=team&status=PENDING") : Promise.resolve({ items: [] }),
        has("attendance") && regApprover ? apiFetch<{ items: Regularization[] }>("/api/attendance/regularizations?scope=team&status=PENDING") : Promise.resolve({ items: [] }),
        has("attendance") && isHr ? apiFetch<{ items: RemoteRequest[] }>("/api/attendance/remote-requests?scope=all&status=PENDING") : Promise.resolve({ items: [] }),
        apiFetch<{ items: Policy[] }>("/api/policies"),
      ]);

      const next: DashboardSnapshot = {
        me: meRes,
        today: attendance.days.find((d) => d.date === todayIso()) ?? null,
        summary: attendance.summary,
        department: dept,
        reports: reportsRes,
        holidays: hol.items.filter((h) => h.date >= todayIso()).slice(0, 5),
        balances: leaveBalances?.balances ?? null,
        pendingLeave: leaveReqs.items,
        pendingReg: regReqs.items,
        // HR can't decide their own remote day, so keep it out of their queue.
        pendingRemote: remoteReqs.items.filter((r) => r.employee.id !== meRes.employee?.id),
        policies: policiesRes.items,
      };
      setSnapshot(SNAPSHOT_KEY, next);
      setToday(next.today);
      setSummary(next.summary);
      setDepartment(next.department);
      setReports(next.reports);
      setHolidays(next.holidays);
      setBalances(next.balances);
      setPendingLeave(next.pendingLeave);
      setPendingReg(next.pendingReg);
      setPendingRemote(next.pendingRemote);
      setPolicies(next.policies);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  // The profile card (reporting manager, photo, direct reports) was read once on mount, so a change made
  // elsewhere (another tab, the mobile app, HR) never showed while this page stayed open. Re-read it,
  // bypassing the GET cache, whenever the tab comes back into view.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      apiFetch<Me>("/api/me", { cache: "no-store" })
        .then(setMe)
        .catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  async function punch(action: PunchAction) {
    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      setNotice(punchMessage(action, await punchWithLocation(action)));
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function decideLeave(id: string, decision: "approve" | "reject") {
    setBusy(id);
    try {
      await apiFetch(`/api/leave/requests/${id}/${decision}`, { method: "POST" });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function decideRemote(id: string, decision: "approve" | "reject") {
    setBusy(id);
    try {
      await apiFetch(`/api/attendance/remote-requests/${id}/${decision}`, { method: "POST" });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function decideReg(id: string, decision: "approve" | "reject") {
    setBusy(id);
    try {
      await apiFetch(`/api/attendance/regularizations/${id}/${decision}`, { method: "POST" });
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <LogoLoadingScreen overlay />;

  const has = (m: string) => me?.session.plan.modules.includes(m) ?? false;
  const canExportAttendance = has("attendance") && !!me?.session.permissions.some((p) => p === "attendance.report_all" || p === "attendance.report_team");
  const pendingCount = pendingLeave.length + pendingReg.length + pendingRemote.length;
  const canManagePolicies = !!me?.session.permissions.includes("policies.manage");

  async function showCalendar() {
    try {
      calendar.setFeed(await apiFetch("/api/calendar/preference", { method: "PUT", body: JSON.stringify({ enabled: true }) }));
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (isMobile) {
    return (
      <MobileHome
        me={me}
        today={today}
        summary={summary}
        department={department}
        reports={reports}
        holidays={holidays}
        balances={balances}
        policies={policies}
        canManagePolicies={canManagePolicies}
        onPoliciesChanged={load}
        calendar={calendar}
        busy={busy}
        notice={notice}
        error={error}
        onPunch={punch}
        onShowCalendar={showCalendar}
        has={has}
      />
    );
  }

  return (
    <div>
      <PageHeader
        title={`${greeting()}, ${me?.session.name.split(" ")[0]}`}
        description={todayFormatted()}
        actions={
          canExportAttendance && (
            // This month's summary from the Team report (all employees with report_all, direct reports with report_team).
            <Button asChild variant="secondary">
              <a href={`/api/attendance/report?month=${todayIso().slice(0, 7)}&format=csv`}>
                <DownloadIcon size={16} />
                Download attendance CSV
              </a>
            </Button>
          )
        }
      />
      {error && <div className="mb-5"><Alert>{error}</Alert></div>}

      <div className="grid gap-5 lg:grid-cols-3">
        {me?.employee && (
          <ProfileCard
            employee={me.employee}
            action={
              calendar.feed?.status === "declined" ? (
                <Button variant="ghost" size="sm" onClick={showCalendar} className="sm:ml-2">
                  <CalendarIcon size={14} />
                  Show my calendar
                </Button>
              ) : undefined
            }
          />
        )}

        {has("attendance") && <TodayCard today={today} shift={me?.shift ?? null} busy={busy} notice={notice} onPunch={punch} />}

        {(has("leave") || has("attendance")) && <DepartmentCard department={department} canApplyLeave={has("leave")} />}

        {has("attendance") && reports && (reports.members.length > 0 || reports.manager) && (
          <ReportsCard members={reports.members} manager={reports.manager ?? null} />
        )}

        {pendingCount > 0 && (
          <Card className="lg:col-span-3">
            <CardTitle
              action={
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
                  {pendingCount} waiting
                </span>
              }
            >
              Needs your approval
            </CardTitle>
            <ul className="-mx-2 divide-y divide-border">
              {pendingLeave.map((r) => (
                <ApprovalRow
                  key={r.id}
                  name={r.employee.name}
                  title={r.leaveType.name}
                  detail={`${formatDate(r.fromDate)} – ${formatDate(r.toDate)}, ${r.days} ${r.days === 1 ? "day" : "days"}`}
                  reason={r.reason}
                  disabled={busy === r.id}
                  onApprove={() => decideLeave(r.id, "approve")}
                  onReject={() => decideLeave(r.id, "reject")}
                />
              ))}
              {pendingReg.map((r) => (
                <ApprovalRow
                  key={r.id}
                  name={r.employee.name}
                  title="Attendance correction"
                  detail={`${formatDate(r.date)}, ${formatTime(new Date(r.checkIn))}–${formatTime(new Date(r.checkOut))}`}
                  reason={r.reason}
                  disabled={busy === r.id}
                  onApprove={() => decideReg(r.id, "approve")}
                  onReject={() => decideReg(r.id, "reject")}
                />
              ))}
              {pendingRemote.map((r) => (
                <ApprovalRow
                  key={r.id}
                  name={r.employee.name}
                  title="Remote work"
                  detail={`${formatDate(r.date)}, ${formatTime(new Date(r.checkIn))}–${formatTime(new Date(r.checkOut))}, ${formatMinutes(r.workedMinutes)} worked outside the office`}
                  disabled={busy === r.id}
                  onApprove={() => decideRemote(r.id, "approve")}
                  onReject={() => decideRemote(r.id, "reject")}
                />
              ))}
            </ul>
          </Card>
        )}

        <CalendarCard calendar={calendar} className="lg:col-span-3" />

        {has("leave") && (
          <Card className="lg:col-span-1">
            <CardTitle>Upcoming holidays</CardTitle>
            {holidays.length === 0 ? (
              <p className="text-sm text-muted-foreground">No more holidays this year.</p>
            ) : (
              <ul className="space-y-3">
                {holidays.map((h) => {
                  const d = parseIsoDate(h.date);
                  return (
                    <li key={h.id} className="flex items-center gap-3 rounded-xl bg-muted p-2.5 ring-1 ring-inset ring-border">
                      <span className="flex size-12 shrink-0 flex-col items-center justify-center rounded-lg bg-card leading-none ring-1 ring-border">
                        <span className="text-[10px] font-semibold text-rose-500">{d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}</span>
                        <span className="mt-0.5 text-lg font-semibold text-foreground">{d.getUTCDate()}</span>
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-foreground">{h.name}</span>
                        <span className="block text-xs text-muted-foreground">{d.toLocaleString("en-GB", { weekday: "long", timeZone: "UTC" })}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        )}

        <PoliciesCard
          policies={policies}
          canManage={canManagePolicies}
          onChanged={load}
          className="lg:col-span-2"
        />

        {ANDROID_APK_URL && (
          <Card>
            <CardTitle>Mobile app</CardTitle>
            <p className="text-sm text-muted-foreground">
              Install PeopleHub on Android to check in, apply for leave and approve on the go.
            </p>
            <Button asChild className="mt-4 w-full">
              <a href={ANDROID_APK_URL} target="_blank" rel="noopener noreferrer">
                Download Android APK
              </a>
            </Button>
          </Card>
        )}
      </div>
    </div>
  );
}

function TodayCard({
  today,
  shift,
  busy,
  notice,
  onPunch,
}: {
  today: AttendanceToday;
  shift: MeShift | null;
  busy: string | null;
  notice: string | null;
  onPunch: (a: PunchAction) => void;
}) {
  const onTheClock = !!today?.openSince;
  const liveWorkMode = useLiveWorkMode(true);
  const workMode = liveWorkMode ?? today?.workMode ?? null;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Tick every second only while a session is open (the timer shows seconds); otherwise nothing moves.
    const t = setInterval(() => setNow(new Date()), onTheClock ? 1_000 : 15_000);
    return () => clearInterval(t);
  }, [onTheClock]);

  const checkedOut = !onTheClock && !!today?.checkOut;
  // Closed sessions plus the open one, counted live so the ring moves.
  const openSeconds = onTheClock ? Math.max(0, Math.floor((now.getTime() - new Date(today!.openSince!).getTime()) / 1000)) : 0;
  const workedSeconds = (today?.workedMinutes ?? 0) * 60 + openSeconds;
  const workdayMinutes = shift?.minutes ?? DEFAULT_WORKDAY_MINUTES;
  const pct = Math.min(1, workedSeconds / (workdayMinutes * 60));
  const shiftComplete = workedSeconds >= workdayMinutes * 60;
  const sessionCount = today?.sessions.length ?? 0;

  // Checked out before the shift ends = paused (they may check in again); after it ends = done for today.
  // With no shift there's no end to go by, so checking out counts as paused. A new day has no log, so it's idle again.
  const day = onTheClock ? "working" : !checkedOut ? "idle" : shift && now >= new Date(shift.endsAt) ? "done" : "paused";
  const tone = DAY_TONE[day];
  const state =
    day === "working"
      ? sessionCount > 1 ? `On the clock · session ${sessionCount}` : "On the clock"
      : day === "paused" ? "Paused" : day === "done" ? "Checked out for today" : "Not checked in";

  return (
    <section className="relative overflow-hidden rounded-2xl bg-night p-6 text-white shadow-xs ring-1 ring-inset ring-white/5 sm:p-7 lg:col-span-2">
      <div aria-hidden className={`pointer-events-none absolute -right-16 -top-24 size-72 rounded-full blur-3xl transition-colors duration-700 ${tone.glow}`} />
      <div className="relative flex flex-col gap-8 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        {/* Fixed width, so the desk beside it doesn't resize when check-in changes the text here. */}
        <div className="sm:w-[22rem] sm:shrink-0">
          <p className="flex items-center gap-2 text-sm text-white/60">
            <span className={`size-2 rounded-full ${tone.dot}`} />
            {state}
            {workMode && (
              <span
                className={
                  workMode === "OFFICE"
                    ? "ml-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-100 ring-1 ring-inset ring-emerald-400/30"
                    : "ml-1 inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold text-white/80 ring-1 ring-inset ring-white/15"
                }
              >
                <PinIcon size={12} />
                {WORK_MODE_LABEL[workMode]}
              </span>
            )}
          </p>
          <p className="mt-2 text-6xl font-semibold tabular-nums tracking-tight sm:text-7xl">{formatTime(now)}</p>

          <dl className="mt-6 flex gap-8 text-sm">
            <div>
              <dt className="text-white/50">First in</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">{today?.checkIn ? formatTime(new Date(today.checkIn)) : "Not yet logged in"}</dd>
            </div>
            {onTheClock ? (
              <div>
                <dt className="text-white/50">In since</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{formatTime(new Date(today!.openSince!))}</dd>
              </div>
            ) : (
              // Only once they've actually checked out.
              checkedOut && (
                <div>
                  <dt className="text-white/50">Last out</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">{formatTime(new Date(today!.checkOut!))}</dd>
                </div>
              )
            )}
          </dl>

          <div className="mt-6 flex flex-wrap gap-2">
            {!onTheClock ? (
              <Button
                size="lg"
                disabled={busy === "check-in"}
                onClick={() => onPunch("check-in")}
                className="border border-primary/50 bg-primary/25 text-white shadow-sm hover:bg-primary/35 dark:bg-primary/25"
              >
                <LogInIcon size={17} />
                {busy === "check-in" ? "Locating…" : checkedOut ? "Check in again" : "Check in"}
              </Button>
            ) : (
              <Button
                size="lg"
                variant="secondary"
                disabled={busy === "check-out"}
                onClick={() => onPunch("check-out")}
                className={
                  shiftComplete
                    ? "border border-emerald-400/40 bg-emerald-500/20 text-emerald-100 shadow-sm hover:bg-emerald-500/30 dark:bg-emerald-500/20 dark:hover:bg-emerald-500/30"
                    : "border border-rose-400/40 bg-rose-500/20 text-rose-100 shadow-sm hover:bg-rose-500/30 dark:bg-rose-500/20 dark:hover:bg-rose-500/30"
                }
              >
                <LogOutIcon size={17} />
                {busy === "check-out" ? "Locating…" : "Check out"}
              </Button>
            )}
          </div>
          {(notice || today?.remoteStatus) && (
            <p className="mt-3 max-w-sm text-[13px] text-white/60">
              {notice ?? (today!.remoteStatus === "PENDING" ? "Today's remote work request is waiting for HR." : `HR ${today!.remoteStatus!.toLowerCase()} today's remote work.`)}
            </p>
          )}
        </div>

        {/* Takes the space beside the clock (wraps below it when there is under 20rem); the monitor shows time worked. */}
        <DeskScene
          seated={onTheClock}
          screen={{
            time: formatDuration(workedSeconds),
            caption: `of ${workdayMinutes % 60 ? formatMinutes(workdayMinutes) : `${workdayMinutes / 60}h`} today`,
            progress: pct,
          }}
          className="mx-auto h-48 w-full text-white sm:mx-0 sm:h-64 sm:min-w-0 sm:flex-1 sm:basis-80"
        />
      </div>
    </section>
  );
}

const STATUS: Record<DepartmentMember["status"], { label: string; dot: string }> = {
  IN: { label: "Checked in", dot: "bg-emerald-500" },
  OUT: { label: "Checked out", dot: "bg-marigold" },
  NOT_IN: { label: "Not checked in", dot: "bg-muted-foreground/40" },
};

function MemberList({ members }: { members: DepartmentMember[] }) {
  return (
    <ul className="-mx-2 max-h-80 min-h-0 divide-y divide-border overflow-y-auto">
      {members.map((m) => (
        <li key={m.id} className="flex items-center gap-3 px-2 py-2.5">
          <Avatar name={m.name} photoUrl={m.photoUrl} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{m.name}</p>
            {m.designation && <p className="truncate text-xs text-muted-foreground">{m.designation}</p>}
          </div>
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className={`size-2 rounded-full ${STATUS[m.status].dot}`} />
            {STATUS[m.status].label}
            {m.since && <span className="tabular-nums">· {formatTime(new Date(m.since))}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ReportsCard({ members, manager }: { members: DepartmentMember[]; manager: DepartmentMember | null }) {
  const team = [...members, ...(manager ? [manager] : [])].filter(
    (member, index, list) => list.findIndex((m) => m.id === member.id) === index,
  );
  const inCount = team.filter((m) => m.status === "IN").length;
  return (
    <Card className="lg:col-span-3">
      <CardTitle action={<span className="text-xs text-muted-foreground">{inCount} of {team.length} in</span>}>My team</CardTitle>
      <MemberList members={team} />
    </Card>
  );
}

function DepartmentCard({ department, canApplyLeave }: { department: DepartmentStatus | null; canApplyLeave: boolean }) {
  const members = department?.members ?? [];
  const inCount = members.filter((m) => m.status === "IN").length;
  return (
    <Card className="flex h-full flex-col">
      {department && (
        <>
          <CardTitle action={department.department && members.length > 0 ? <span className="text-xs text-muted-foreground">{inCount} of {members.length} in</span> : undefined}>
            {department.department?.name ?? "Department"}
          </CardTitle>
          {!department.department ? (
            <p className="text-sm text-muted-foreground">You aren&apos;t in a department yet.</p>
          ) : members.length === 0 ? (
            <p className="text-sm text-muted-foreground">No one else is in your department.</p>
          ) : (
            <MemberList members={members} />
          )}
        </>
      )}
      {canApplyLeave && (
        <div className="mt-auto pt-5">
          <Button asChild className="w-full">
            <Link href="/leave">
              <CalendarIcon size={16} />
              Apply for leave
            </Link>
          </Button>
        </div>
      )}
    </Card>
  );
}

function ApprovalRow({
  name,
  title,
  detail,
  reason,
  disabled,
  onApprove,
  onReject,
}: {
  name: string;
  title: string;
  detail: string;
  reason?: string;
  disabled: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  return (
    <li className="flex items-start gap-3 px-2 py-3.5 text-left">
      <Avatar name={name} />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground">
          <span className="font-semibold">{name}</span> <span className="text-muted-foreground">requested</span> {title.toLowerCase()}
        </p>
        <p className="text-[13px] text-muted-foreground">
          {detail}
          {reason ? `. “${reason}”` : ""}
        </p>
        <div className="mt-2.5 flex flex-wrap justify-start gap-2">
        <Button size="sm" variant="secondary" disabled={disabled} onClick={onReject} aria-label={`Reject ${name}'s request`}>
          <XIcon size={14} />
          Reject
        </Button>
        <Button size="sm" disabled={disabled} onClick={onApprove} aria-label={`Approve ${name}'s request`}>
          <CheckIcon size={14} />
          Approve
        </Button>
        </div>
      </div>
    </li>
  );
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: displayTimeZone(), hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function todayFormatted() {
  return new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
}
