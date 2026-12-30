"use client";

import { withScreenCache, useScreenState, useScreenLoading, useScreenFetch, useScreenRefresh } from "@/lib/caching/screen-cache";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Briefcase,
  CalendarDays,
  CalendarClock,
  CircleAlert,
  ChevronRight,
  Clock3,
  Lightbulb,
  Megaphone,
  Palmtree,
  SquareCheck,
  UserCheck,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  SmbActivityKind,
  SmbDashboardPayload,
  SmbEventKind,
  SmbGoalStatus,
} from "@/lib/dashboard/smb-dashboard";
import type { DashboardNeedsSummary } from "@/lib/dashboard/needs-attention-widget";
import { NeedsAttentionLinks } from "./NeedsAttentionLinks";

const SHIFTS_ROUTE = "/admin_recruiter/calendar/shifts";
const REQUESTS_ROUTE = "/admin_recruiter/scheduling/requests";

const PANEL_CLASS = "flex w-full min-w-0 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white";
const PANEL_HEADER_CLASS = "flex h-12 shrink-0 items-center justify-between border-b border-[#E5E7EB] px-5";
const PANEL_TITLE_CLASS = "text-[14px] font-semibold leading-5 text-[#111827]!";
const PANEL_LINK_CLASS =
  "inline-flex items-center gap-1 text-[12px] font-semibold leading-4 text-[#012352] transition hover:text-[color:var(--brand-primary)]";

const ACTIVITY_STYLE: Record<SmbActivityKind, { label: string; icon: LucideIcon; tone: string; iconTone: string }> = {
  attendance: {
    label: "Attendance",
    icon: UserCheck,
    tone: "bg-[#ECFDF3] text-[#12AA00]",
    iconTone: "bg-[#ECFDF3] text-[#12AA00]",
  },
  recruitment: {
    label: "Recruitment",
    icon: UserPlus,
    tone: "bg-[#EFF6FF] text-[#0062FF]",
    iconTone: "bg-[#EFF6FF] text-[#0062FF]",
  },
  announcement: {
    label: "Announcement",
    icon: Megaphone,
    tone: "bg-[#FFF7ED] text-[#DC6803]",
    iconTone: "bg-[#FFF7ED] text-[#DC6803]",
  },
  schedule: {
    label: "Schedule",
    icon: CalendarDays,
    tone: "bg-[#F5F3FF] text-[#7C3AED]",
    iconTone: "bg-[#ECFDF3] text-[#12AA00]",
  },
  time_off: {
    label: "Time off",
    icon: Palmtree,
    tone: "bg-[#FFF1F2] text-[#E11D48]",
    iconTone: "bg-[#FFF1F2] text-[#E11D48]",
  },
};

const EVENT_ICON: Record<SmbEventKind, LucideIcon> = {
  holiday: CalendarDays,
  interview: CalendarClock,
  time_off: Palmtree,
};

const GOAL_STYLE: Record<SmbGoalStatus, { label: string; icon: LucideIcon; color: string }> = {
  on_track: { label: "On Track", icon: SquareCheck, color: "#12AA00" },
  at_risk: { label: "At Risk", icon: CircleAlert, color: "#DC6803" },
  off_track: { label: "Off Track", icon: CircleAlert, color: "#E11D48" },
  no_data: { label: "No Data", icon: CircleAlert, color: "#9CA3AF" },
};

function formatCount(value: number | undefined): string {
  return typeof value === "number" ? value.toLocaleString("en-US") : "—";
}

function TrendPill({ changePct }: { changePct: number | null | undefined }) {
  if (changePct === null || changePct === undefined) return null;
  const down = changePct < 0;
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-[14px] ${
        down ? "bg-[#FFF1F2] text-[#E11D48]" : "bg-[#ECFDF3] text-[#12AA00]"
      }`}
      title={`${down ? "Down" : "Up"} ${Math.abs(changePct)}% vs last week`}
    >
      {down ? "−" : "+"}
      {Math.abs(changePct)}%
    </span>
  );
}

function StatCard({
  icon: Icon,
  tint,
  color,
  label,
  value,
  footer,
  trend,
  href,
  loading,
}: {
  icon: LucideIcon;
  tint: string;
  color: string;
  label: string;
  value: number | undefined;
  footer: ReactNode;
  trend?: number | null;
  href: string;
  loading: boolean;
}) {
  return (
    <Link
      href={href}
      className="group flex min-w-0 items-center gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3.5 transition hover:border-[#D1D5DB] hover:shadow-sm"
    >
      <span
        className="flex size-[42px] shrink-0 items-center justify-center rounded-lg"
        style={{ backgroundColor: tint, color }}
        aria-hidden
      >
        <Icon className="size-5" strokeWidth={2} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="truncate text-[11px] font-medium leading-4 text-[#6B7280]">{label}</p>
        <div className="flex items-center justify-between gap-2">
          {loading ? (
            <span className="h-6 w-10 animate-pulse rounded bg-[#F1F5F9]" />
          ) : (
            <span className="text-[20px] font-semibold leading-7 text-[#111827]">{formatCount(value)}</span>
          )}
          {!loading ? <TrendPill changePct={trend} /> : null}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[10px] leading-[14px] text-[#6B7280]">{loading ? " " : footer}</span>
          <ChevronRight className="size-3.5 shrink-0 text-[#9CA3AF] transition group-hover:translate-x-0.5" aria-hidden />
        </div>
      </div>
    </Link>
  );
}

function PanelMessage({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center px-5 py-10 text-center text-[12px] text-[#6B7280]">
      {children}
    </div>
  );
}

function SkeletonList({ count }: { count: number }) {
  return (
    <div className="flex flex-1 flex-col">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex h-[46px] items-center gap-3 px-5">
          <span className="size-7 animate-pulse rounded-full bg-[#F1F5F9]" />
          <span className="h-3 w-2/3 animate-pulse rounded bg-[#F1F5F9]" />
        </div>
      ))}
    </div>
  );
}

function WorkforceOverviewPanel({ data, loading }: { data: SmbDashboardPayload["workforce"]; loading: boolean }) {
  const hasData = data.some((day) => day.scheduled > 0 || (day.clockedIn ?? 0) > 0);
  return (
    <section className={PANEL_CLASS}>
      <div className={PANEL_HEADER_CLASS}>
        <h2 className={PANEL_TITLE_CLASS}>Workforce Overview</h2>
        <Link href="/admin_recruiter/attendance" className={PANEL_LINK_CLASS}>
          View Details <ArrowRight className="size-3" aria-hidden />
        </Link>
      </div>
      <div className="flex flex-1 flex-col px-3 pb-4 pt-4">
        {loading ? (
          <div className="h-[200px] animate-pulse rounded-lg bg-[#F8FAFC]" />
        ) : (
          <div className="relative h-[200px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
                <defs>
                  <linearGradient id="smbClockedInFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4F46E5" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="#4F46E5" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#F1F5F9" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 10, fill: "#6B7280" }} />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10, fill: "#6B7280" }}
                  width={40}
                />
                <Tooltip
                  contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#E5E7EB" }}
                  labelStyle={{ fontWeight: 600, color: "#111827" }}
                />
                <Line
                  type="linear"
                  dataKey="scheduled"
                  name="Scheduled"
                  stroke="#CBD5E1"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                />
                <Area
                  type="linear"
                  dataKey="clockedIn"
                  name="Clocked in"
                  stroke="#4F46E5"
                  strokeWidth={2}
                  fill="url(#smbClockedInFill)"
                  dot={{ r: 3, fill: "#4F46E5", strokeWidth: 0 }}
                  activeDot={{ r: 4 }}
                  connectNulls={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
            {!hasData ? (
              <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-[12px] text-[#6B7280]">
                No shifts or clock-ins this week yet.
              </p>
            ) : null}
          </div>
        )}
        <div className="mt-3 flex items-center justify-center gap-6 text-[10px] text-[#6B7280]">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#4F46E5]" aria-hidden /> Clocked in
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#CBD5E1]" aria-hidden /> Scheduled
          </span>
        </div>
      </div>
    </section>
  );
}

function productivityMessage(changePct: number | null): { text: string; tone: string } {
  if (changePct === null) {
    return {
      text: "Clock-ins from your team will show how productivity changes over time.",
      tone: "bg-[#F9FAFB] text-[#374151]",
    };
  }
  if (changePct > 0) {
    return {
      text: `Great job! Your team's productivity is ${changePct}% higher than last period.`,
      tone: "bg-[#ECFDF3] text-[#065F46]",
    };
  }
  if (changePct < 0) {
    return {
      text: `Heads up: your team's productivity is ${Math.abs(changePct)}% lower than last period.`,
      tone: "bg-[#FFF7ED] text-[#9A3412]",
    };
  }
  return { text: "Your team's productivity is steady compared to last period.", tone: "bg-[#F9FAFB] text-[#374151]" };
}

function BusinessSnapshotPanel({
  snapshot,
  loading,
}: {
  snapshot: SmbDashboardPayload["snapshot"] | undefined;
  loading: boolean;
}) {
  const change = snapshot?.productivityChangePct ?? null;
  const down = change !== null && change < 0;
  const changeColor = change === null ? "#9CA3AF" : down ? "#E11D48" : "#12AA00";
  const goal = GOAL_STYLE[snapshot?.goalStatus ?? "no_data"];
  const GoalIcon = goal.icon;
  const message = productivityMessage(change);

  return (
    <section className={PANEL_CLASS}>
      <div className={PANEL_HEADER_CLASS}>
        <h2 className={PANEL_TITLE_CLASS}>Business Snapshot</h2>
      </div>
      {loading ? (
        <div className="m-5 h-[200px] animate-pulse rounded-lg bg-[#F8FAFC]" />
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-5 p-5">
          <div className="grid flex-1 grid-cols-1 items-center gap-6 sm:grid-cols-2 sm:gap-0 sm:divide-x sm:divide-[#E5E7EB]">
            <div className="flex flex-col items-center justify-center gap-1 text-center">
              <p className="flex items-center gap-1 text-[28px] font-semibold leading-9" style={{ color: changeColor }}>
                {change === null ? "—" : `${change > 0 ? "+" : ""}${change}%`}
                {change !== null && change !== 0 ? (
                  down ? (
                    <ArrowDown className="size-5" aria-hidden />
                  ) : (
                    <ArrowUp className="size-5" aria-hidden />
                  )
                ) : null}
              </p>
              <p className="text-[12px] font-semibold leading-4 text-[#111827]">Team Productivity</p>
              <p className="text-[10px] leading-[14px] text-[#6B7280]">
                {snapshot ? `${snapshot.hoursThisPeriod} hrs vs ${snapshot.hoursLastPeriod} hrs last period` : "vs last period"}
              </p>
            </div>
            <div className="flex flex-col items-center justify-center gap-1 text-center">
              <p className="flex items-center gap-1.5 text-[28px] font-semibold leading-9" style={{ color: goal.color }}>
                <GoalIcon className="size-6" aria-hidden />
                {goal.label}
              </p>
              <p className="text-[12px] font-semibold leading-4 text-[#111827]">Business Goals</p>
              <p className="text-[10px] leading-[14px] text-[#6B7280]">
                {snapshot?.quarterLabel ?? ""}
                {snapshot?.weekAttendancePct != null ? ` · ${snapshot.weekAttendancePct}% shift attendance` : ""}
              </p>
            </div>
          </div>
          <div className={`flex items-center gap-2.5 rounded-lg px-4 py-3 text-[12px] leading-4 ${message.tone}`}>
            <Lightbulb className="size-4 shrink-0" aria-hidden />
            <span>{message.text}</span>
          </div>
        </div>
      )}
    </section>
  );
}

function RecentActivityPanel({ items, loading }: { items: SmbDashboardPayload["recentActivity"]; loading: boolean }) {
  return (
    <section className={PANEL_CLASS}>
      <div className={PANEL_HEADER_CLASS}>
        <h2 className={PANEL_TITLE_CLASS}>Recent Activity</h2>
        <Link href="/admin_recruiter/notifications" className={PANEL_LINK_CLASS}>
          View All <ArrowRight className="size-3" aria-hidden />
        </Link>
      </div>
      {loading ? (
        <SkeletonList count={5} />
      ) : items.length === 0 ? (
        <PanelMessage>No recent activity yet.</PanelMessage>
      ) : (
        <ul className="flex flex-1 flex-col py-1">
          {items.map((item) => {
            const style = ACTIVITY_STYLE[item.kind];
            const Icon = style.icon;
            return (
              <li key={item.id}>
                <Link href={item.href} className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-[#F8FAFC]">
                  <span
                    className={`flex size-7 shrink-0 items-center justify-center rounded-full ${style.iconTone}`}
                    aria-hidden
                  >
                    <Icon className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium leading-4 text-[#012352]">{item.title}</p>
                    <p className="truncate text-[10px] leading-[15px] text-[#6B7280]">{item.agoLabel}</p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[9px] font-medium leading-[14px] ${style.tone}`}
                  >
                    {style.label}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** FSD 4.3: SMB Quick Actions. Manage Clients and View Submission are Staffing-only. */
const QUICK_ACTIONS: ReadonlyArray<{ label: string; href: string; icon: LucideIcon }> = [
  { label: "Create a job", href: "/admin_recruiter/jobs/new", icon: Briefcase },
  { label: "Review applicants", href: "/admin_recruiter/applications", icon: UserPlus },
  { label: "Schedule an interview", href: "/admin_recruiter/calendar", icon: CalendarDays },
  { label: "Post a shift", href: SHIFTS_ROUTE, icon: Clock3 },
  { label: "Approve PTO", href: REQUESTS_ROUTE, icon: Palmtree },
];

function QuickActionsPanel() {
  return (
    <section className={PANEL_CLASS} aria-label="Quick actions">
      <div className={PANEL_HEADER_CLASS}>
        <h2 className={PANEL_TITLE_CLASS}>Quick Actions</h2>
      </div>
      <div className="flex flex-wrap gap-2 px-5 py-4">
        {QUICK_ACTIONS.map(({ label, href, icon: Icon }) => (
          <Link
            key={label}
            href={href}
            className="inline-flex items-center gap-2 rounded-md border border-[#E5E7EB] bg-white px-3 py-2 text-[12px] font-semibold leading-4 text-[#012352] transition hover:border-[color:var(--brand-primary)] hover:text-[color:var(--brand-primary)]"
          >
            <Icon className="size-3.5" aria-hidden />
            {label}
          </Link>
        ))}
      </div>
    </section>
  );
}

/** FSD H3: people waiting on onboarding + Needs attention widget links. */
function NeedsAttentionPanel({
  items,
  needsSummary,
  loading,
}: {
  items: SmbDashboardPayload["needsAttention"];
  needsSummary?: DashboardNeedsSummary;
  loading: boolean;
}) {
  return (
    <section className={PANEL_CLASS}>
      <div className={PANEL_HEADER_CLASS}>
        <h2 className={PANEL_TITLE_CLASS}>Needs Attention</h2>
        <div className="flex items-center gap-3">
          <Link href="/admin_recruiter/notifications" className={PANEL_LINK_CLASS}>
            Activity log
          </Link>
          <Link href="/admin_recruiter/applications" className={PANEL_LINK_CLASS}>
            View All <ArrowRight className="size-3" aria-hidden />
          </Link>
        </div>
      </div>
      <NeedsAttentionLinks summary={needsSummary} loading={loading} isSmb />
      {loading ? (
        <SkeletonList count={5} />
      ) : items.length === 0 ? (
        <PanelMessage>Nobody is waiting on onboarding.</PanelMessage>
      ) : (
        <ul className="flex flex-1 flex-col gap-px bg-[#ECF1F9]">
          {items.map((item) => (
            <li key={item.id} className="bg-white">
              <Link
                href={item.href}
                className="flex h-12 items-center justify-between gap-3 px-5 transition hover:bg-[#F8FAFC]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <CircleAlert className="size-4 shrink-0 text-[#F59E0B]" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] font-medium leading-4 text-[#012352]">{item.name}</span>
                    <span className="block truncate text-[10px] leading-[15px] text-[#6B7280]">{item.subtitle}</span>
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-[#9CA3AF]" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** FSD H4: Open Jobs by Department / Location (SMB has no clients, so no Jobs by Client). */
function OpenJobsPanel({ items, loading }: { items: SmbDashboardPayload["openJobs"]; loading: boolean }) {
  return (
    <section className={PANEL_CLASS}>
      <div className={PANEL_HEADER_CLASS}>
        <h2 className={PANEL_TITLE_CLASS}>Open Jobs by Department / Location</h2>
        <Link href="/admin_recruiter/jobs" className={PANEL_LINK_CLASS}>
          View All <ArrowRight className="size-3" aria-hidden />
        </Link>
      </div>
      {loading ? (
        <SkeletonList count={5} />
      ) : items.length === 0 ? (
        <PanelMessage>No open jobs right now.</PanelMessage>
      ) : (
        <ul className="flex flex-1 flex-col gap-px bg-[#ECF1F9]">
          {items.map((group) => (
            <li
              key={group.key}
              className="grid h-10 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_64px] items-center bg-white"
            >
              <span className="truncate px-5 text-[12px] leading-4 text-black">{group.department}</span>
              <span className="truncate px-5 text-[10px] leading-[15px] text-[#6B7280]">{group.location}</span>
              <span className="whitespace-nowrap px-5 text-right text-[12px] font-semibold leading-4 text-[#012352]">
                {group.count}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function UpcomingEventsPanel({ items, loading }: { items: SmbDashboardPayload["upcomingEvents"]; loading: boolean }) {
  return (
    <section className={PANEL_CLASS}>
      <div className={PANEL_HEADER_CLASS}>
        <h2 className={PANEL_TITLE_CLASS}>Upcoming Events</h2>
        <Link href="/admin_recruiter/calendar" className={PANEL_LINK_CLASS}>
          View Calendar <ArrowRight className="size-3" aria-hidden />
        </Link>
      </div>
      {loading ? (
        <SkeletonList count={5} />
      ) : items.length === 0 ? (
        <PanelMessage>No upcoming events. Holidays, interviews and approved time off will appear here.</PanelMessage>
      ) : (
        <ul className="flex flex-1 flex-col py-1">
          {items.map((event) => {
            const Icon = EVENT_ICON[event.kind];
            return (
              <li key={event.id}>
                <Link href={event.href} className="flex items-center gap-3 px-5 py-2.5 transition hover:bg-[#F8FAFC]">
                  <span
                    className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#ECFDF3] text-[#12AA00]"
                    aria-hidden
                  >
                    <Icon className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium leading-4 text-[#012352]">{event.title}</p>
                    <p className="truncate text-[10px] leading-[15px] text-[#6B7280]">{event.subtitle}</p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[9px] font-medium leading-[14px] ${
                      event.isToday ? "bg-[#FEF3C7] text-[#B45309]" : "bg-[#FFF7ED] text-[#DC6803]"
                    }`}
                  >
                    {event.dateLabel}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

  function SmbDashboardClient() {
  const screenFetch = useScreenFetch();
  const [loading, setLoading] = useScreenLoading(true, "SmbDashboardClient.data");
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useScreenState<SmbDashboardPayload | null>("SmbDashboardClient.data", null, true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await screenFetch("/api/admin/smb-dashboard", { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as SmbDashboardPayload & { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to load dashboard");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [screenFetch, setData, setLoading]);
  useScreenRefresh(loadDashboard);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const stats = data?.stats;

  return (
    <div className="relative flex w-full min-w-0 flex-col gap-5 admin-recruiter-page-pad pt-[30px]! pb-8!">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[16px] font-medium leading-6 text-[#111827]">{data?.greeting ?? "Good morning"},</p>
          <h1 className="truncate text-[24px] font-semibold leading-8 text-[#111827]!">{data?.userName ?? "there"}!</h1>
          <p className="mt-1 text-[13px] leading-5 text-[#6B7280]">
            Here&apos;s what&apos;s happening across your business today.
          </p>
        </div>
        {data?.todayLabel ? (
          <p className="whitespace-nowrap text-[12px] leading-4 text-[#6B7280]">{data.todayLabel}</p>
        ) : null}
      </header>

      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="shrink-0 rounded-md border border-red-300 px-3 py-1 text-xs font-semibold hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      ) : null}

      <section className="relative flex min-h-[132px] flex-col justify-center gap-3 overflow-hidden rounded-xl bg-[#111111] p-5">
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <Image
            src="/dashboard-bg-smb.jpg"
            alt=""
            fill
            priority
            sizes="(min-width: 1280px) 1200px, 100vw"
            className="object-cover object-center grayscale"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/55 to-black/10" />
        </div>
        <p className="relative text-[10px] font-semibold uppercase leading-4 tracking-wide text-[color:var(--brand-primary)]">
          Your workforce, our priority
        </p>
        <div className="relative flex flex-col gap-1.5">
          <h2 className="text-[18px] font-semibold leading-7 text-white!">Build a stronger team, faster.</h2>
          <p className="max-w-[340px] text-[11px] leading-4 text-white/85">
            Manage your job postings, track candidates, and keep your workforce on schedules — all in one place.
          </p>
        </div>
        <div className="relative flex gap-2.5">
          <Link
            href={SHIFTS_ROUTE}
            className="inline-flex items-center justify-center rounded-md bg-[color:var(--brand-primary)] px-3 py-1.5 text-[11px] font-semibold leading-4 text-white transition hover:brightness-95"
          >
            Post a Shift
          </Link>
          <Link
            href={`${SHIFTS_ROUTE}?open=1`}
            className="inline-flex items-center justify-center rounded-md border border-white/80 px-3 py-1.5 text-[11px] font-semibold leading-4 text-white transition hover:bg-white/10"
          >
            View Open Shifts
          </Link>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* FSD H2 / BUG-534: SMB default KPI set. "Workers" wording kept for SMB (product decision). */}
        <StatCard
          icon={Users}
          tint="#EEF2FF"
          color="#4F46E5"
          label="Active Workers"
          value={stats?.totalEmployees.value}
          trend={stats?.totalEmployees.changePct}
          footer="vs last week"
          href="/admin_recruiter/workers"
          loading={loading}
        />
        <StatCard
          icon={UserPlus}
          tint="#EFF6FF"
          color="#0062FF"
          label="New Candidates"
          value={stats?.newCandidates?.value}
          trend={stats?.newCandidates?.changePct}
          footer="Last 7 days"
          href="/admin_recruiter/applications"
          loading={loading}
        />
        <StatCard
          icon={UserCheck}
          tint="#ECFDF3"
          color="#12AA00"
          label="Newly Onboarded"
          value={stats?.newlyOnboarded?.value}
          trend={stats?.newlyOnboarded?.changePct}
          footer="Last 7 days"
          href="/admin_recruiter/workers"
          loading={loading}
        />
        <StatCard
          icon={SquareCheck}
          tint="#FFF7ED"
          color="#EA580C"
          label="Hired"
          value={stats?.hired?.value}
          footer="All time"
          href="/admin_recruiter/applications"
          loading={loading}
        />
      </div>

      <QuickActionsPanel />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <WorkforceOverviewPanel data={data?.workforce ?? []} loading={loading} />
        <BusinessSnapshotPanel snapshot={data?.snapshot} loading={loading} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <RecentActivityPanel items={data?.recentActivity ?? []} loading={loading} />
        <UpcomingEventsPanel items={data?.upcomingEvents ?? []} loading={loading} />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <NeedsAttentionPanel items={data?.needsAttention ?? []} needsSummary={data?.needsSummary} loading={loading} />
        <OpenJobsPanel items={data?.openJobs ?? []} loading={loading} />
      </div>
    </div>
  );
}


export default withScreenCache("dashboard", SmbDashboardClient, "SmbDashboardClient.data");
