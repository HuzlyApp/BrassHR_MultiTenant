"use client";

import type { ApplicantPortalTab } from "./types";
import { WORKER_PORTAL_PAGE_PAD_CLASS, WORKER_SCHEDULE_SUBTITLE_STYLE, WORKER_SCHEDULE_TITLE_STYLE } from "./worker-schedule-typography";

type Props = {
  activeTab: ApplicantPortalTab;
  onChange: (tab: ApplicantPortalTab) => void;
};

export function ApplicantPortalTabs({ activeTab, onChange }: Props) {
  const tabs: { id: ApplicantPortalTab; label: string }[] = [
    { id: "schedule", label: "Time clock" },
    { id: "timesheets", label: "My timesheets" },
    { id: "corrections", label: "Corrections" },
    { id: "attendance", label: "Attendance" },

  ];
  if (activeTab === "notes") tabs.push({ id: "notes", label: "Announcements" });

  return (
    <div className={`${WORKER_PORTAL_PAGE_PAD_CLASS} pb-0 pt-0`}>
      <h1 className="pt-5 font-semibold" style={WORKER_SCHEDULE_TITLE_STYLE}>Timesheets</h1>
      <p className="mt-1 text-sm text-slate-500">Clock in and out, check your hours and fix punches in one place.</p>
      <div className="worker-section-tabs flex min-w-0 overflow-x-auto whitespace-nowrap border-b border-slate-200">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(tab.id)}
              className={`border-b-2 px-4 pb-3 pt-5 text-[14px] leading-5 transition ${
                active
                  ? "border-[color:var(--brand-primary)] font-medium text-[color:var(--brand-primary)]"
                  : "border-transparent font-normal text-[#012352] hover:text-[#334155]"
              }`}
              style={WORKER_SCHEDULE_SUBTITLE_STYLE}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
