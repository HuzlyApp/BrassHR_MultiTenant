"use client";

import Link from "next/link";
import { AlertTriangle, Bell, ChevronRight, Clock, ShieldCheck, Sun, type LucideIcon } from "lucide-react";
import type { DashboardNeedsSummary } from "@/lib/dashboard/needs-attention-widget";

type NeedsLinkRow = {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  count: number;
  icon: LucideIcon;
  toneClass: string;
};

export function NeedsAttentionLinks({
  summary,
  loading = false,
  isSmb = false,
}: {
  summary?: DashboardNeedsSummary;
  loading?: boolean;
  isSmb?: boolean;
}) {
  if (loading && !summary) {
    return (
      <div className="divide-y divide-[#ECF1F9] border-b border-[#ECF1F9]" aria-busy="true">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="flex h-12 items-center justify-between px-5">
            <div className="h-3 w-1/2 animate-pulse rounded bg-[#F1F5F9]" />
            <div className="h-5 w-7 animate-pulse rounded-full bg-[#F1F5F9]" />
          </div>
        ))}
      </div>
    );
  }

  const rows: NeedsLinkRow[] = [
    {
      id: "schedule-attention",
      title: "Schedule · Needs attention",
      subtitle: "Open shifts, call-outs, requests, availability and credential conflicts",
      href: "/admin_recruiter/calendar/shifts?open=attention",
      count: summary?.scheduleAttentionCount ?? 0,
      icon: AlertTriangle,
      toneClass: "bg-[#FEF2F2] text-[#DC2626]",
    },
    {
      id: "timekeeping-exceptions",
      title: "Timekeeping exceptions",
      subtitle: "Missed punches and no-shows from the last 7 days",
      href: "/admin_recruiter/attendance?exceptions=1",
      count: summary?.timekeepingExceptionsCount ?? 0,
      icon: Clock,
      toneClass: "bg-[#FFFBEB] text-[#D97706]",
    },
    {
      id: "credential-reviews",
      title: "Credential reviews",
      subtitle: "Uploads waiting for approval",
      href: "/admin_recruiter/calendar/shifts?open=attention&tab=credential_review",
      count: summary?.credentialReviewsCount ?? 0,
      icon: ShieldCheck,
      toneClass: "bg-[#EFF6FF] text-[#2563EB]",
    },
    {
      id: "time-off-requests",
      title: "Time-off requests",
      subtitle: "Shows where each person works and the coverage impact",
      href: "/admin_recruiter/scheduling/who-is-off",
      count: summary?.timeOffRequestsCount ?? 0,
      icon: Sun,
      toneClass: "bg-[#FFF7ED] text-[#EA580C]",
    },
    {
      id: "activity",
      title: "Activity",
      subtitle: isSmb
        ? "Unread updates from clients and employees"
        : "Unread updates from clients and workers",
      href: "/admin_recruiter/notifications",
      count: summary?.unreadActivityCount ?? 0,
      icon: Bell,
      toneClass: "bg-[#F1F5F9] text-[#012352]",
    },
  ];

  return (
    <ul className="divide-y divide-[#ECF1F9] border-b border-[#ECF1F9]" aria-label="Needs attention shortcuts">
      {rows.map((row) => {
        const Icon = row.icon;
        return (
          <li key={row.id}>
            <Link
              prefetch={false}
              href={row.href}
              className="flex items-center justify-between gap-3 px-5 py-2.5 transition hover:bg-[#F8FAFC]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`flex size-8 shrink-0 items-center justify-center rounded-lg ${row.toneClass}`}
                  aria-hidden
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-semibold leading-4 text-[#0F172A]">
                    {row.title}
                  </p>
                  <p className="truncate text-[10px] leading-[15px] text-[#6B7280]">
                    {row.subtitle}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span
                  className={`inline-flex min-w-[24px] items-center justify-center rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                    row.count > 0
                      ? "bg-[#FEF2F2] text-[#B91C1C]"
                      : "bg-[#F1F5F9] text-[#475569]"
                  }`}
                >
                  {row.count}
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
