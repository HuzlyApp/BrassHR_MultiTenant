"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import {
  getRememberedApplicantsListUrl,
  getRememberedJobTitle,
  readRecentBreadcrumbs,
  RECENT_BREADCRUMBS_EVENT,
  sanitizeRecruiterHrefForEdition,
  type RecentBreadcrumbItem,
} from "@/lib/admin/recruiter-navigation-context";

export const JOBS_DASHBOARD_HREF = "/admin_recruiter/jobs";
export const JOBS_LISTING_HREF = "/admin_recruiter/jobs?view=all";
export const JOB_CANDIDATES_HREF = "/admin_recruiter/applications";

export type JobsBreadcrumbPage =
  | "dashboard"
  | "jobs"
  | "job-candidates"
  | "applicants"
  | "job-details"
  | "applicant"
  | "ai-analysis"
  | "hiring-journey";

type Crumb = {
  label: string;
  sublabel?: string;
  href?: string;
};

type JobsBreadcrumbProps = {
  page: JobsBreadcrumbPage;
  /** Overrides the Applicants link when drilling into a specific job. */
  jobCandidatesHref?: string;
  jobId?: string | null;
  jobTitle?: string | null;
  applicantId?: string | null;
  applicantName?: string | null;
  applicantHref?: string | null;
  /** Current page's trail key; the trail is cut at this page when revisiting it. */
  currentKey?: string;
  showRecent?: boolean;
  edition?: "smb" | "staffing" | null;
  className?: string;
};

function buildCrumbs(params: {
  page: JobsBreadcrumbPage;
  jobCandidatesHref: string;
  jobId?: string | null;
  jobTitle?: string | null;
  applicantName?: string | null;
  applicantHref?: string | null;
}): Crumb[] {
  const { page, jobCandidatesHref, jobId, jobTitle, applicantName, applicantHref } = params;
  const trimmedJobId = jobId?.trim() || "";
  const resolvedJobLabel = jobTitle?.trim() || (trimmedJobId ? getRememberedJobTitle(trimmedJobId) : null);
  const resolvedApplicantLabel = applicantName?.trim() || "Applicant";

  const jobCrumb: Crumb | null = trimmedJobId
    ? {
        label: resolvedJobLabel || "Job Details",
        href: `/admin_recruiter/jobs/${encodeURIComponent(trimmedJobId)}`,
      }
    : null;

  const applicantsCrumb: Crumb = {
    label: "Applicants",
    href: jobCandidatesHref,
  };

  switch (page) {
    case "dashboard":
      return [{ label: "Jobs Dashboard" }];
    case "jobs":
      return [
        { label: "Jobs Dashboard", href: JOBS_DASHBOARD_HREF },
        { label: "Jobs" },
      ];
    case "job-details":
      return [
        { label: "Jobs Dashboard", href: JOBS_DASHBOARD_HREF },
        { label: "Jobs", href: JOBS_LISTING_HREF },
        { label: resolvedJobLabel || "Job Details" },
      ];
    case "job-candidates":
      return [
        { label: "Jobs Dashboard", href: JOBS_DASHBOARD_HREF },
        { label: "Jobs", href: JOBS_LISTING_HREF },
        ...(jobCrumb ? [jobCrumb] : []),
        { label: "Applicants" },
      ];
    case "applicants":
      return [{ label: "Applicants" }];
    case "applicant":
      return trimmedJobId
        ? [
            { label: "Jobs Dashboard", href: JOBS_DASHBOARD_HREF },
            { label: "Jobs", href: JOBS_LISTING_HREF },
            ...(jobCrumb ? [jobCrumb] : []),
            applicantsCrumb,
            { label: resolvedApplicantLabel },
          ]
        : [
            applicantsCrumb,
            { label: resolvedApplicantLabel },
          ];
    case "hiring-journey":
      return trimmedJobId
        ? [
            { label: "Jobs Dashboard", href: JOBS_DASHBOARD_HREF },
            { label: "Jobs", href: JOBS_LISTING_HREF },
            ...(jobCrumb ? [jobCrumb] : []),
            applicantsCrumb,
            { label: resolvedApplicantLabel, href: applicantHref || undefined },
            { label: "Hiring Journey" },
          ]
        : [
            applicantsCrumb,
            { label: resolvedApplicantLabel, href: applicantHref || undefined },
            { label: "Hiring Journey" },
          ];
    case "ai-analysis":
      return trimmedJobId
        ? [
            { label: "Jobs Dashboard", href: JOBS_DASHBOARD_HREF },
            { label: "Jobs", href: JOBS_LISTING_HREF },
            ...(jobCrumb ? [jobCrumb] : []),
            applicantsCrumb,
            ...(applicantName?.trim() || applicantHref
              ? [{ label: resolvedApplicantLabel, href: applicantHref || undefined }]
              : []),
            { label: "AI Analysis" },
          ]
        : [
            applicantsCrumb,
            ...(applicantName?.trim() || applicantHref
              ? [{ label: resolvedApplicantLabel, href: applicantHref || undefined }]
              : []),
            { label: "AI Analysis" },
          ];
    default:
      return [];
  }
}

export function JobsBreadcrumb({
  page,
  jobCandidatesHref,
  jobId,
  jobTitle,
  applicantName,
  applicantHref,
  currentKey,
  showRecent = true,
  edition = null,
  className = "mb-4",
}: JobsBreadcrumbProps) {
  const [recentItems, setRecentItems] = useState<RecentBreadcrumbItem[]>([]);

  useEffect(() => {
    if (!showRecent) {
      setRecentItems([]);
      return;
    }
    const sync = () => setRecentItems(readRecentBreadcrumbs(currentKey));
    sync();
    window.addEventListener(RECENT_BREADCRUMBS_EVENT, sync);
    return () => window.removeEventListener(RECENT_BREADCRUMBS_EVENT, sync);
  }, [currentKey, showRecent]);

  const resolvedApplicantsHref = sanitizeRecruiterHrefForEdition(
    jobCandidatesHref?.trim() ||
      (jobId?.trim() ? getRememberedApplicantsListUrl(jobId) : JOB_CANDIDATES_HREF),
    edition
  );

  const crumbs = buildCrumbs({
    page,
    jobCandidatesHref: resolvedApplicantsHref,
    jobId,
    jobTitle,
    applicantName,
    applicantHref,
  });

  const currentLabel = crumbs[crumbs.length - 1]?.label ?? "";
  // One breadcrumb line: the user's navigation trail when there is one (so they can
  // step back the way they came), otherwise the static page hierarchy.
  const useTrail = showRecent && recentItems.length > 0 && Boolean(currentLabel);
  const trailCrumbs: Crumb[] = useTrail
    ? [
        ...recentItems.map((item) => ({
          label: item.label,
          sublabel: item.sublabel,
          href: sanitizeRecruiterHrefForEdition(item.href, edition),
        })),
        { label: currentLabel },
      ]
    : crumbs;

  if (trailCrumbs.length <= 1) return null;

  return (
    <nav
      className={`flex flex-wrap items-center gap-1.5 text-sm text-[#64748B] ${className}`}
      aria-label="Breadcrumb"
    >
      {trailCrumbs.map((crumb, index) => {
        const isLast = index === trailCrumbs.length - 1;
        const title = crumb.sublabel ? `${crumb.label} (${crumb.sublabel})` : crumb.label;
        return (
          <span key={`${crumb.label}-${index}`} className="inline-flex min-w-0 items-center gap-1.5">
            {index > 0 ? <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
            {crumb.href && !isLast ? (
              <Link
                href={crumb.href}
                className="inline-flex max-w-[260px] min-w-0 cursor-pointer items-center gap-1 transition hover:text-[color:var(--brand-primary)] hover:underline"
                title={title}
              >
                <span className="truncate">{crumb.label}</span>
                {crumb.sublabel ? (
                  <span className="shrink-0 text-xs font-normal text-[#94A3B8]">({crumb.sublabel})</span>
                ) : null}
              </Link>
            ) : (
              <span className="max-w-[260px] truncate font-medium text-[#0F172A]" title={title}>
                {crumb.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

/** Candidates listing trail (non-jobs entry). */
export function CandidatesBreadcrumb({
  currentLabel,
  backHref = "/admin_recruiter/applications",
  backLabel = "Applicants",
  className = "mb-4",
}: {
  currentLabel: string;
  backHref?: string;
  backLabel?: string;
  className?: string;
}) {
  return (
    <nav className={`flex flex-wrap items-center gap-2 text-sm text-[#64748B] ${className}`} aria-label="Breadcrumb">
      <Link
        href={backHref}
        className="cursor-pointer transition hover:text-[color:var(--brand-primary)] hover:underline"
      >
        {backLabel}
      </Link>
      <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="font-medium text-[#0F172A]">{currentLabel}</span>
    </nav>
  );
}

export function jobCandidatesHrefForJob(jobId?: string | null): string {
  const id = jobId?.trim();
  return id
    ? `${JOB_CANDIDATES_HREF}?jobId=${encodeURIComponent(id)}`
    : JOB_CANDIDATES_HREF;
}
