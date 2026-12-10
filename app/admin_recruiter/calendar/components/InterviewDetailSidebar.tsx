"use client";

import { useEffect, type ReactNode } from "react";
import { CalendarClock, Eye, X } from "lucide-react";
import type { AdminInterviewItem } from "@/app/api/admin/applicant-appointments/route";
import { formatInterviewDate, formatInterviewTimeRange } from "@/lib/interviews/format";

const MEETING_TYPE_LABEL: Record<AdminInterviewItem["meetingType"], string> = {
  online: "Video interview",
  phone: "Phone interview",
  in_person: "In-person interview",
};

const INTERVIEW_ROUND_LABEL: Record<AdminInterviewItem["interviewRound"], string> = {
  interview: "Interview",
  follow_up: "Follow-up interview",
};

const STATUS_LABEL: Record<AdminInterviewItem["status"], string> = {
  upcoming: "Upcoming",
  rescheduled: "Rescheduled",
  completed: "Completed",
  cancelled: "Cancelled",
};

const STATUS_CLASS: Record<AdminInterviewItem["status"], string> = {
  upcoming: "bg-blue-50 text-blue-700 ring-blue-200",
  rescheduled: "bg-amber-50 text-amber-800 ring-amber-200",
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  cancelled: "bg-slate-100 text-slate-700 ring-slate-200",
};

const LINK_CLASS = "text-[color:var(--brand-primary,#bc8b41)] underline underline-offset-2 break-all";

function DetailRow({
  label,
  value,
  children,
  wide = false,
}: {
  label: string;
  value?: string | null;
  children?: ReactNode;
  /** Spans both columns on wider panels. */
  wide?: boolean;
}) {
  const display = value?.trim() || "—";
  return (
    <div className={`border-b border-[#F1F5F9] py-3 ${wide ? "sm:col-span-2" : ""}`}>
      <dt className="text-xs font-medium uppercase tracking-wide text-[#64748B]">{label}</dt>
      <dd className="mt-1 whitespace-pre-line break-words text-sm font-medium text-[#0F172A]">
        {children ?? display}
      </dd>
    </div>
  );
}

function safeHttpUrl(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function PersonLine({ name, email }: { name: string; email: string }) {
  const showEmail = email && email.toLowerCase() !== name.trim().toLowerCase();
  return (
    <span className="block">
      {name}
      {showEmail ? <span className="font-normal text-[#64748B]"> · {email}</span> : null}
    </span>
  );
}

type InterviewDetailSidebarProps = {
  interview: AdminInterviewItem | null;
  open: boolean;
  onClose: () => void;
  onReschedule: (interview: AdminInterviewItem) => void;
};

export function InterviewDetailSidebar({
  interview,
  open,
  onClose,
  onReschedule,
}: InterviewDetailSidebarProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open || !interview) return null;

  const canReschedule = interview.status !== "cancelled" && interview.status !== "completed";
  const timeLabel = formatInterviewTimeRange(interview.startsAt, interview.endsAt);
  const dateLabel = formatInterviewDate(interview.startsAt);
  const meetingUrl = safeHttpUrl(interview.meetingLink);
  const scheduledBy = interview.scheduledBy;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
      <button
        type="button"
        className="absolute inset-0 bg-black/40"
        aria-label="Close interview details"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="interview-detail-title"
        className="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] px-5 py-4">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-[#64748B]">Interview</p>
            <h2
              id="interview-detail-title"
              className="mt-1 break-words text-lg font-semibold text-[#0F172A]"
            >
              {interview.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E5E7EB] text-[#64748B] transition hover:bg-[#F8FAFC]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-2">
          <dl className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
            <DetailRow label="Applicant" value={interview.applicantName} />
            <DetailRow label="Email">
              {interview.applicantEmail ? (
                <a href={`mailto:${interview.applicantEmail}`} className={LINK_CLASS}>
                  {interview.applicantEmail}
                </a>
              ) : (
                "—"
              )}
            </DetailRow>
            <DetailRow label="Job" value={interview.jobTitle} wide />
            <DetailRow label="Interview type" value={INTERVIEW_ROUND_LABEL[interview.interviewRound ?? "interview"]} />
            <DetailRow label="Status">
              <span
                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${STATUS_CLASS[interview.status]}`}
              >
                {STATUS_LABEL[interview.status] ?? interview.status}
              </span>
            </DetailRow>
            <DetailRow label="Date" value={dateLabel} />
            <DetailRow label="Time" value={timeLabel} />
            <DetailRow label="Timezone" value="Eastern Time" />
            <DetailRow label="Meeting format" value={MEETING_TYPE_LABEL[interview.meetingType]} />
            {interview.meetingType === "in_person" ? (
              <DetailRow label="Location" value={interview.location} wide />
            ) : interview.meetingType === "online" ? (
              <DetailRow label="Meeting link" wide>
                {meetingUrl ? (
                  <a href={meetingUrl} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
                    {interview.meetingLink}
                  </a>
                ) : (
                  interview.meetingLink?.trim() || "Not added"
                )}
              </DetailRow>
            ) : null}
            <DetailRow label="Interviewers" wide>
              {interview.interviewers.length > 0
                ? interview.interviewers.map((item) => (
                    <PersonLine key={item.email || item.name} name={item.name} email={item.email} />
                  ))
                : "No interviewers assigned"}
            </DetailRow>
            {scheduledBy ? (
              <DetailRow label="Scheduled by" wide>
                <PersonLine name={scheduledBy.name} email={scheduledBy.email} />
              </DetailRow>
            ) : null}
            <DetailRow label="Description" value={interview.description} wide />
            <DetailRow label="Internal notes" value={interview.notes} wide />
            <DetailRow label="Candidate message" value={interview.candidateNotes} wide />
          </dl>
        </div>

        <div className="border-t border-[#E5E7EB] px-5 py-4">
          {canReschedule ? (
            <button
              type="button"
              onClick={() => onReschedule(interview)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-95"
              style={{ backgroundColor: "var(--brand-primary, #bc8b41)" }}
            >
              <CalendarClock className="h-4 w-4" aria-hidden />
              Reschedule
            </button>
          ) : (
            <p className="text-center text-sm text-[#64748B]">
              This interview cannot be rescheduled.
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}

export function InterviewListActionButtons({
  interview,
  onView,
  onReschedule,
}: {
  interview: AdminInterviewItem;
  onView: (interview: AdminInterviewItem) => void;
  onReschedule: (interview: AdminInterviewItem) => void;
}) {
  const canReschedule = interview.status !== "cancelled" && interview.status !== "completed";

  return (
    <div className="inline-flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        onClick={() => onView(interview)}
        className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#E5E7EB] text-[#475569] transition hover:bg-[#F8FAFC]"
        aria-label="View interview"
        title="View"
      >
        <Eye className="h-4 w-4" aria-hidden />
      </button>
      {canReschedule ? (
        <button
          type="button"
          onClick={() => onReschedule(interview)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[color:var(--brand-primary,#bc8b41)] text-[color:var(--brand-primary,#bc8b41)] transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary,#bc8b41)_8%,white)]"
          aria-label="Reschedule interview"
          title="Reschedule"
        >
          <CalendarClock className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
