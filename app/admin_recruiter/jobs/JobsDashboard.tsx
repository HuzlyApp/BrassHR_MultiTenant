"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import {
  CANDIDATES_PAGE_TITLE_CLASS,
  CANDIDATES_PAGE_TITLE_STYLE,
} from "@/app/admin_recruiter/candidates/candidates-typography";
import { jobMatchesDashboardSearchTags } from "@/lib/jobs/jobs-list-search";
import { isJobRequisitionOpen } from "@/lib/jobs/public-application-routing";
import { normalizeJobRequisitionStatus } from "@/lib/jobs/job-status";
import { closedGroupPickerLabel, groupStatuses } from "@/lib/jobs/application-statuses/groups";
import BrandedSvgIcon from "@/app/components/BrandedSvgIcon";
import { MobileCollapsibleMetrics } from "@/app/admin_recruiter/components/MobileCollapsibleMetrics";
import {
  recordRecentBreadcrumb,
} from "@/lib/admin/recruiter-navigation-context";
import { JobsBreadcrumb } from "./JobsBreadcrumb";
import { JobsAdvancedSearchBar } from "./JobsAdvancedSearchBar";
import { JobsGridView, JOBS_GRID_INFINITE_PAGE_SIZE } from "./JobsGridView";
import { JobsCardBulkSelectHeader } from "./JobsCardBulkSelectHeader";
import { JobsBulkSelectionSnackbar } from "./JobsBulkSelectionSnackbar";
import {
  hiredApplicantCount,
  strongMatchCount,
  type JobListRow,
} from "./render-job-list-cell";

const JOBS_ICONS = "/icons/jobs-icons";
const JOBS_CREATE_PLUS_ICON_SRC = `${JOBS_ICONS}/create-plus.svg`;

type KpiIcon = {
  src: string;
  bg: string;
  leafWidth: number;
  leafHeight: number;
};

type KpiCard = {
  id?: string;
  label: string;
  value: number | string;
  icon: KpiIcon;
  href: string;
  sortOrder?: number;
  groupName?: string | null;
  groupDescription?: string | null;
  groupSortOrder?: number | null;
  groupSystemKey?: string | null;
};

const JOBS_LISTING_HREF = "/admin_recruiter/jobs?view=all";
const JOBS_NEW_HREF = "/admin_recruiter/jobs/new";
const JOBS_OPEN_HREF = `${JOBS_LISTING_HREF}&tab=open`;
const APPLICATIONS_HREF = "/admin_recruiter/applications";
const CANDIDATES_HREF = "/admin_recruiter/applications";

const JOBS_VIEW_ALL_BUTTON_CLASS =
  "inline-flex h-8 w-full shrink-0 items-center justify-center rounded-lg border border-[color:var(--brand-primary)] bg-white px-3 font-[Inter,sans-serif] text-xs font-semibold leading-4 text-[color:var(--brand-primary)] no-underline transition hover:bg-[color:color-mix(in_srgb,var(--brand-primary)_6%,white)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,var(--brand-primary)_30%,transparent)] sm:w-auto";

const JOBS_CREATE_BUTTON_CLASS =
  "inline-flex h-8 w-full shrink-0 items-center justify-center gap-1 rounded-lg bg-[color:var(--brand-primary)] px-3 font-[Inter,sans-serif] text-xs font-semibold leading-4 text-white no-underline transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:color-mix(in_srgb,var(--brand-primary)_35%,transparent)] sm:w-auto";

const STATUS_KPI_ICONS: Record<string, KpiIcon> = {
  new: { src: `${JOBS_ICONS}/kpi-bi-people.svg`, bg: "#DFFFD3", leafWidth: 30, leafHeight: 30 },
  reviewing: { src: `${JOBS_ICONS}/kpi-video-people.svg`, bg: "#EAE2D9", leafWidth: 30, leafHeight: 30 },
  interviewing: { src: `${JOBS_ICONS}/kpi-people-call.svg`, bg: "#F5ECF9", leafWidth: 30, leafHeight: 30 },
  shortlisted: { src: `${JOBS_ICONS}/kpi-user-check.svg`, bg: "#D0FF79", leafWidth: 24.38, leafHeight: 26.88 },
  hired: { src: `${JOBS_ICONS}/kpi-check-ring.svg`, bg: "#FFEAD2", leafWidth: 25, leafHeight: 25 },
  rejected: { src: `${JOBS_ICONS}/kpi-usergroup-delete.svg`, bg: "#FFD7DC", leafWidth: 30, leafHeight: 30 },
  undecided: { src: `${JOBS_ICONS}/kpi-folder-people.svg`, bg: "#E2EEFF", leafWidth: 30, leafHeight: 30 },
  archived: { src: `${JOBS_ICONS}/kpi-wavy-check.svg`, bg: "#D5FFE5", leafWidth: 30, leafHeight: 30 },
};

const FALLBACK_STATUS_ICONS: KpiIcon[] = [
  { src: `${JOBS_ICONS}/kpi-reicon-people.svg`, bg: "#F9ECEC", leafWidth: 30, leafHeight: 30 },
  { src: `${JOBS_ICONS}/kpi-formkit-people.svg`, bg: "#ECE5FF", leafWidth: 28.13, leafHeight: 30 },
  { src: `${JOBS_ICONS}/kpi-star-badge.svg`, bg: "#CFFFDE", leafWidth: 27.2, leafHeight: 27.37 },
  { src: `${JOBS_ICONS}/kpi-shield-check.svg`, bg: "#FFF1E2", leafWidth: 30, leafHeight: 30 },
];

type StatusKpiRow = {
  id: string;
  name: string;
  systemKey: string | null;
  color: string | null;
  sortOrder?: number;
  groupName?: string | null;
  groupDescription?: string | null;
  groupSortOrder?: number | null;
  groupSystemKey?: string | null;
  applicationCount?: number;
};

function statusCardHref(status: StatusKpiRow): string {
  return `${APPLICATIONS_HREF}?tab=${encodeURIComponent(status.id)}`;
}

function statusCardIcon(status: StatusKpiRow, index: number): KpiIcon {
  const mapped = status.systemKey ? STATUS_KPI_ICONS[status.systemKey] : undefined;
  const fallback = FALLBACK_STATUS_ICONS[index % FALLBACK_STATUS_ICONS.length];
  const icon = mapped ?? fallback;
  if (status.color && /^#([0-9a-f]{6})$/i.test(status.color)) {
    return { ...icon, bg: `${status.color}33` };
  }
  return icon;
}

type JobsDashboardProps = {
  jobs: JobListRow[];
  loading: boolean;
  tenantSlug: string | null;
  hotJobIds: Set<string>;
  totalCandidateCount?: number | null;
  selectedIds: Set<string>;
  onToggleSelect: (jobId: string) => void;
  onSelectAll: (jobIds: string[]) => void;
  onClearSelection: () => void;
  selectedPublishedCount: number;
  selectedArchivableCount: number;
  archiveBusy?: boolean;
  deleteBusy?: boolean;
  exportDisabled?: boolean;
  onBulkUnpublish: () => void;
  onBulkArchive: () => void;
  onBulkDelete: () => void;
  onExportCsv: () => void;
  onExportXls: () => void;
  onImportFromMsp: () => void;
  onImportJobsCsv?: () => void;
  onAddCandidate: (job: JobListRow) => void;
  onImportCandidates: (job: JobListRow) => void;
  onDelete: (jobId: string) => void;
  onArchive: (jobId: string) => void;
  onUnarchive: (jobId: string) => void;
  onCloseJob?: (jobId: string) => void;
  onReopenJob?: (jobId: string) => void;
  onBulkClose?: () => void;
  onBulkReopen?: () => void;
  selectedClosableCount?: number;
  selectedReopenableCount?: number;
  canEditJobs?: boolean;
  canDeleteJobs?: boolean;
  isSmb?: boolean;
};

function JobsKpiIcon({ src, bg, leafWidth, leafHeight }: KpiIcon) {
  return (
    <div
      className="flex size-[50px] shrink-0 items-center justify-center overflow-hidden rounded-xl p-1"
      style={{ backgroundColor: bg }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        width={leafWidth}
        height={leafHeight}
        className="shrink-0 object-contain"
        style={{ width: leafWidth, height: leafHeight }}
        aria-hidden
      />
    </div>
  );
}

function JobsKpiCard({ label, value, icon, href }: KpiCard) {
  return (
    <Link
      href={href}
      className="flex min-h-[80px] items-center overflow-hidden rounded-lg border border-[#E5E7EB] bg-white p-[14px] transition hover:border-[color:var(--brand-primary)] hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--brand-primary)]"
      aria-label={`${label}: ${value}`}
    >
      <div className="flex w-full items-center gap-[14px]">
        <JobsKpiIcon {...icon} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="font-[Inter,sans-serif] text-xs font-semibold leading-4 text-[#374151]">{label}</p>
          <p className="font-[Inter,sans-serif] text-2xl font-semibold leading-8 text-black">{value}</p>
        </div>
      </div>
    </Link>
  );
}

function sumMetric(jobs: JobListRow[], pick: (job: JobListRow) => number): number {
  return jobs.reduce((total, job) => total + pick(job), 0);
}

function isActiveJob(job: JobListRow): boolean {
  return (
    normalizeJobRequisitionStatus(String(job.status ?? "")) === "open" && isJobRequisitionOpen(job)
  );
}

function buildSummaryCards(jobs: JobListRow[], totalCandidateCount?: number | null): KpiCard[] {
  const visible = jobs.filter(
    (job) => normalizeJobRequisitionStatus(String(job.status ?? "")) !== "archived"
  );
  const totalCandidates = typeof totalCandidateCount === "number" && Number.isFinite(totalCandidateCount) && totalCandidateCount >= 0
    ? totalCandidateCount : "—";
  const strongMatches = sumMetric(visible, strongMatchCount);
  const onboarded = sumMetric(visible, hiredApplicantCount);

  return [
    {
      label: "Active Jobs",
      value: visible.filter(isActiveJob).length,
      href: JOBS_OPEN_HREF,
      icon: { src: `${JOBS_ICONS}/kpi-bag.svg`, bg: "#DFEBFF", leafWidth: 30, leafHeight: 30 },
    },
    {
      label: "Total Applicants",
      value: totalCandidates,
      href: CANDIDATES_HREF,
      icon: {
        src: `${JOBS_ICONS}/kpi-formkit-people.svg`,
        bg: "#ECE5FF",
        leafWidth: 28.13,
        leafHeight: 30,
      },
    },
    {
      label: "Strong Matches",
      value: strongMatches,
      href: `${APPLICATIONS_HREF}?matchScore=90_100`,
      icon: { src: `${JOBS_ICONS}/kpi-star-badge.svg`, bg: "#CFFFDE", leafWidth: 27.2, leafHeight: 27.37 },
    },
    {
      label: "Onboarded",
      value: onboarded,
      href: `${APPLICATIONS_HREF}?tab=hired`,
      icon: { src: `${JOBS_ICONS}/kpi-shield-check.svg`, bg: "#FFF1E2", leafWidth: 30, leafHeight: 30 },
    },
  ];
}

export function JobsDashboard({
  jobs,
  loading,
  tenantSlug,
  hotJobIds,
  totalCandidateCount = null,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  selectedPublishedCount,
  selectedArchivableCount,
  archiveBusy = false,
  deleteBusy = false,
  exportDisabled = false,
  onBulkUnpublish,
  onBulkArchive,
  onBulkDelete,
  onExportCsv,
  onExportXls,
  onImportFromMsp,
  onImportJobsCsv,
  onAddCandidate,
  onImportCandidates,
  onDelete,
  onArchive,
  onUnarchive,
  onCloseJob,
  onReopenJob,
  onBulkClose,
  onBulkReopen,
  selectedClosableCount = 0,
  selectedReopenableCount = 0,
  canEditJobs = true,
  canDeleteJobs = true,
  isSmb = false,
}: JobsDashboardProps) {
  const [appliedSearchTags, setAppliedSearchTags] = useState<string[]>([]);
  const [statusCards, setStatusCards] = useState<KpiCard[] | null>(null);
  const [cardBulkSelectMode, setCardBulkSelectMode] = useState(false);
  const summaryCards = useMemo(
    () => buildSummaryCards(jobs, totalCandidateCount),
    [jobs, totalCandidateCount]
  );

  useEffect(() => {
    recordRecentBreadcrumb({
      key: "dashboard",
      label: "Jobs Dashboard",
      href: "/admin_recruiter/jobs",
      kind: "dashboard",
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/admin/application-statuses?activeOnly=1&includeCounts=1", {
          cache: "no-store",
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Failed to load statuses");
        if (cancelled) return;
        const statuses = ((payload.statuses ?? []) as StatusKpiRow[]).filter(
          (status) => status.systemKey !== "archived"
        );
        setStatusCards(
          statuses.map((status, index) => ({
            id: status.id,
            label: status.name,
            value: Number(status.applicationCount ?? 0),
            href: statusCardHref(status),
            icon: statusCardIcon(status, index),
            sortOrder: Number(status.sortOrder ?? index),
            groupName: status.groupName ?? null,
            groupDescription: status.groupDescription ?? null,
            groupSortOrder:
              status.groupSortOrder == null ? null : Number(status.groupSortOrder),
            groupSystemKey: status.groupSystemKey ?? null,
          }))
        );
      } catch {
        if (!cancelled) setStatusCards([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const workspaceJobs = useMemo(() => {
    return jobs.filter((job) => {
      if (normalizeJobRequisitionStatus(String(job.status ?? "")) === "archived") return false;
      return jobMatchesDashboardSearchTags(job, appliedSearchTags);
    });
  }, [jobs, appliedSearchTags]);

  const workspaceSelectedCount = useMemo(() => {
    let count = 0;
    for (const job of workspaceJobs) {
      if (selectedIds.has(job.id)) count += 1;
    }
    return count;
  }, [workspaceJobs, selectedIds]);

  const allWorkspaceSelected =
    workspaceJobs.length > 0 && workspaceJobs.every((job) => selectedIds.has(job.id));
  const someWorkspaceSelected = workspaceJobs.some((job) => selectedIds.has(job.id));

  const statusMetricsContent =
    statusCards === null ? (
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <div
            key={index}
            className="min-h-[80px] animate-pulse rounded-lg border border-[#E5E7EB] bg-white p-[14px]"
          />
        ))}
      </div>
    ) : statusCards.length > 0 ? (
      <div className="space-y-4">
        {groupStatuses(
          statusCards.map((card, index) => ({
            ...card,
            id: card.id ?? card.href,
            name: card.label,
            sortOrder: card.sortOrder ?? index,
            groupId: card.groupName ?? null,
            groupName: card.groupName ?? null,
            groupDescription: card.groupDescription ?? null,
            groupSortOrder: card.groupSortOrder ?? null,
            groupSystemKey: card.groupSystemKey ?? null,
          }))
        ).map((section) => (
          <section key={section.key} className="space-y-2">
            {section.name !== "Ungrouped" ? (
              <h2
                className="text-xs font-semibold uppercase tracking-wide text-[#64748B]"
                title={section.description ?? undefined}
              >
                {section.shared ? closedGroupPickerLabel(section.name) : section.name}
              </h2>
            ) : null}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {section.statuses.map((card) => (
                <JobsKpiCard key={card.href} {...card} />
              ))}
            </div>
          </section>
        ))}
      </div>
    ) : null;

  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      <div>
        <JobsBreadcrumb page="dashboard" currentKey="dashboard" edition={isSmb ? "smb" : "staffing"} className="mb-2" />
        <h1 className={`${CANDIDATES_PAGE_TITLE_CLASS} shrink-0`} style={CANDIDATES_PAGE_TITLE_STYLE}>
          Jobs Dashboard
        </h1>
      </div>

      <div className="flex w-full min-w-0 flex-col gap-5">
        <p className="text-xs text-[#64748B]">Total Applicants counts unique people with applications, including closed applications. Candidates also includes profiles without an application.</p>
        <MobileCollapsibleMetrics
          className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4"
          expandedContent={statusMetricsContent}
        >
          {summaryCards.map((card) => (
            <JobsKpiCard key={card.label} {...card} />
          ))}
        </MobileCollapsibleMetrics>
      </div>

      {/* Same white card shell as Jobs listing card view — infinite scroll, no pagination. */}
      <section className="w-full min-w-0 overflow-hidden rounded-[12px] border border-[#E5E7EB] bg-white">
        <JobsAdvancedSearchBar
          tags={appliedSearchTags}
          onApplySearch={setAppliedSearchTags}
          onResetSearch={() => setAppliedSearchTags([])}
          searching={loading}
        />

        <div className="flex w-full flex-col gap-3 border-b border-[#E5E7EB] px-[14px] py-3">
          <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:gap-3">
            {canEditJobs && onImportJobsCsv ? (
              <button
                type="button"
                onClick={onImportJobsCsv}
                className={`${JOBS_VIEW_ALL_BUTTON_CLASS} cursor-pointer gap-1.5`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Import Jobs
              </button>
            ) : null}
            {canEditJobs ? (
              <Link href={JOBS_NEW_HREF} className={JOBS_CREATE_BUTTON_CLASS}>
                <span className="relative size-4 shrink-0 overflow-hidden" aria-hidden>
                  <BrandedSvgIcon
                    src={JOBS_CREATE_PLUS_ICON_SRC}
                    className="absolute left-1/2 top-1/2 h-[9.33px] w-[9.33px] -translate-x-1/2 -translate-y-1/2"
                    color="#FFFFFF"
                  />
                </span>
                Create a job
              </Link>
            ) : null}
            <Link href={JOBS_LISTING_HREF} className={JOBS_VIEW_ALL_BUTTON_CLASS}>
              View All Jobs
            </Link>
            <Link href={APPLICATIONS_HREF} className={JOBS_VIEW_ALL_BUTTON_CLASS}>
              View Candidates
            </Link>
          </div>
        </div>

        {cardBulkSelectMode ? (
          <JobsBulkSelectionSnackbar
            totalSelectedCount={workspaceSelectedCount}
            unpublishDisabled={selectedPublishedCount === 0}
            archiveDisabled={archiveBusy || selectedArchivableCount === 0}
            exportDisabled={exportDisabled}
            canEdit={canEditJobs}
            canDelete={canDeleteJobs}
            busy={archiveBusy || deleteBusy}
            onUnpublish={onBulkUnpublish}
            onArchive={onBulkArchive}
            onDelete={onBulkDelete}
            isSmb={isSmb}
            closeDisabled={selectedClosableCount === 0}
            reopenDisabled={selectedReopenableCount === 0}
            onCloseJobs={onBulkClose}
            onReopenJobs={onBulkReopen}
            onExportCsv={onExportCsv}
            onExportXls={onExportXls}
            onImportFromMsp={onImportFromMsp}
            onClear={onClearSelection}
          />
        ) : null}

        <div className="w-full">
          <div className="px-[14px] pb-2 pt-4">
            <JobsCardBulkSelectHeader
              bulkSelectEnabled={cardBulkSelectMode}
              onBulkSelectEnabledChange={(enabled) => {
                setCardBulkSelectMode(enabled);
                if (!enabled) onClearSelection();
              }}
              selectAllChecked={allWorkspaceSelected}
              selectAllIndeterminate={someWorkspaceSelected && !allWorkspaceSelected}
              selectAllDisabled={workspaceJobs.length === 0}
              onSelectAllChange={() => {
                if (allWorkspaceSelected) {
                  onSelectAll([]);
                  return;
                }
                onSelectAll(workspaceJobs.map((job) => job.id));
              }}
            />
          </div>

          <JobsGridView
            jobs={workspaceJobs}
            loading={loading}
            emptyMessage={
              appliedSearchTags.length > 0 ? "No jobs match your search." : "No jobs to show yet."
            }
            tenantSlug={tenantSlug}
            hotJobIds={hotJobIds}
            padded
            infiniteScrollPageSize={JOBS_GRID_INFINITE_PAGE_SIZE}
            selectedIds={selectedIds}
            selectionMode={cardBulkSelectMode}
            onToggleSelect={cardBulkSelectMode ? onToggleSelect : undefined}
            onAddCandidate={onAddCandidate}
            onImportCandidates={onImportCandidates}
            onDelete={onDelete}
            onArchive={onArchive}
            onUnarchive={onUnarchive}
            onCloseJob={onCloseJob}
            onReopenJob={onReopenJob}
            canEditJobs={canEditJobs}
            canDeleteJobs={canDeleteJobs}
            isSmb={isSmb}
          />
        </div>
      </section>
    </div>
  );
}
