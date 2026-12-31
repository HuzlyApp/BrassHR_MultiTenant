"use client";

import { withScreenCache, useScreenState, useScreenLoading, useScreenFetch, useScreenRefresh } from "@/lib/caching/screen-cache";

import { ApplicationMatchStatusBadge } from "./ApplicationMatchStatusBadge";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  HelpCircle,
  X,
} from "lucide-react";
import { ApplicantJobsPopover } from "@/app/admin_recruiter/applications/ApplicantJobsPopover";
import {
  ApplicantsMetricsCards,
  buildTimeframeOptionsFromApi,
  type TimeframeKey,
} from "@/app/admin_recruiter/applications/ApplicantsMetricsCards";
import {
  resolvePreHireStageNameFromStatusLanes,
  type PreHireStageLaneHint,
} from "@/lib/jobs/application-statuses/resolve-pre-hire-stage";
import { isPreHireStatusStageName } from "@/lib/jobs/application-statuses/stage-assignments";
import { ArchiveApplicantConfirmModal } from "@/app/admin_recruiter/applications/ArchiveApplicantConfirmModal";
import { ApplicantsFilterBar } from "@/app/admin_recruiter/applications/ApplicantsFilterBar";
import { applicantGroupKey, groupApplicantRows } from "@/app/admin_recruiter/applications/group-applicant-rows";
import {
  ApplicationsJobHeaderCard,
  formatJobPostedOn,
} from "@/app/admin_recruiter/applications/ApplicationsJobHeaderCard";
import ImportCandidatesModal from "@/app/admin_recruiter/applications/ImportCandidatesModal";
import { CandidatesListSkeleton } from "@/app/admin_recruiter/candidates/CandidatesListSkeleton";
import { ListSortableHeader } from "@/app/admin_recruiter/components/ListSortableHeader";
import {
  applicationListHeaderAlign,
  applicationListSortFromToolbar,
  applicationToolbarSortBy,
  EMPTY_APPLICATION_LIST_SORT,
  isApplicationListSortableColumn,
  sortApplicationRows,
  toggleApplicationListSort,
  type ApplicationListSortState,
} from "@/lib/admin/application-list-sort";
import {
  exportApplicationsCsv,
  exportApplicationsXls,
} from "@/app/admin_recruiter/applications/export-applications";
import {
  applicationMatchesDateAppliedFilter,
  applicationMatchesMatchScoreFilter,
  EditApplicationsFiltersModal,
  EMPTY_APPLICATIONS_EXTENDED_FILTERS,
  type ApplicationsExtendedFilterValues,
} from "@/app/admin_recruiter/applications/EditApplicationsFiltersModal";
import { JobsBreadcrumb } from "@/app/admin_recruiter/jobs/JobsBreadcrumb";
import {
  recordRecentBreadcrumb,
  sanitizeRecruiterHrefForEdition,
} from "@/lib/admin/recruiter-navigation-context";
import { CandidateListAvatar } from "@/app/admin_recruiter/components/CandidateListAvatar";
import { ColumnsEditorModal } from "@/app/admin_recruiter/components/ColumnsEditorModal";
import { BulkDeleteConfirmModal } from "@/app/admin_recruiter/components/BulkDeleteConfirmModal";
import { CandidateBulkSelectionBar } from "@/app/admin_recruiter/components/CandidateBulkSelectionBar";
import { ClaimCandidatesConfirmModal } from "@/app/admin_recruiter/components/ClaimCandidatesConfirmModal";
import { ListPaginationControls, ListPaginationShowLabel } from "@/app/admin_recruiter/components/ListPaginationControls";
import { ListTableCheckbox } from "@/app/admin_recruiter/components/ListTableCheckbox";
import { CurrentStageCell } from "@/app/admin_recruiter/components/CurrentStageCell";
import { MultiJobApplicantsBanner } from "@/app/admin_recruiter/components/MultiJobApplicantsBanner";
import { postClaimApplications } from "@/app/admin_recruiter/candidates/claim-client";
import { isApplicationClaimEligible } from "@/lib/candidates/claim";
import { useAdminHeaderData } from "@/lib/admin/hooks/use-admin-header-data";
import AddCallLogModal from "@/app/admin_recruiter/components/AddCallLogModal";
import CandidateCommunicationDialog from "@/app/admin_recruiter/components/CandidateCommunicationDialog";
import { ScheduleInterviewModal } from "@/app/admin_recruiter/calendar/components/ScheduleInterviewModal";
import {
  invitationSuccessMessage,
  type ScheduleInterviewPayload,
} from "@/lib/interviews/schedule-payload";
import SuccessModal from "@/app/components/SuccessModal";
import ErrorModal from "@/app/components/ErrorModal";
import { CandidateProfileIconLink } from "@/app/admin_recruiter/candidates/CandidateProfileIconLink";
import {
  candidateAiAnalysisHref,
  candidateApplicantProfileHref,
} from "@/app/admin_recruiter/candidates/candidate-links";
import { CandidatePreHireIconLink } from "@/app/admin_recruiter/candidates/CandidatePreHireIconLink";
import { useTenantBranding } from "@/app/components/tenant/TenantBrandingContext";
import {
  CANDIDATES_PAGE_TITLE_CLASS,
  CANDIDATES_PAGE_TITLE_STYLE,
} from "@/app/admin_recruiter/candidates/candidates-typography";
import {
  resolveApplicationApplicantEmail,
  resolveApplicationApplicantLocation,
  resolveApplicationApplicantName,
  resolveApplicationApplicantPhone,
  resolveApplicationWorkerId,
} from "@/lib/jobs/application-applicant-display";
import {
  applicationReferenceSourceTagClassName,
  formatApplicationReferenceSourceLabel,
} from "@/lib/jobs/application-reference-source";
import {
  applicationCurrentStageMeta,
  applicationStatusDotClassName,
  applicationStatusLabel,
  normalizeApplicationStatus,
  resolveApproveStatusOption,
  type ApplicationPipelineStatus,
} from "@/lib/jobs/application-status";
import {
  applicationRowStatusId,
  isApplicationRowArchived,
  matchesApplicationStatusTab,
} from "@/lib/jobs/application-status-tab";
import { isAnalyzedJobApplication } from "@/lib/jobs/job-list-application-metrics";
import { isClosedPipelineApplication, isInProcessPipelineApplication } from "@/lib/jobs/pipeline-summary";
import { formatPhoneForDisplay } from "@/lib/admin/worker-profile-field-client";
import toast from "react-hot-toast";
import { isOpenJobRequisitionStatus } from "@/lib/jobs/job-status";
import {
  BRAAS_PRIMARY,
  brandingToCssVars,
} from "@/lib/tenant/tenant-branding";
import {
  APPLICATION_EDITABLE_COLUMNS,
  DEFAULT_APPLICATION_COLUMNS,
  applicationColumnLabel,
  applicationListColumnClassName,
  ensureActionsLast,
  loadApplicationColumnOrder,
  saveApplicationColumnOrder,
  type ApplicationColumnId,
} from "./application-columns";
import { applicationAiAnalysisHref } from "./CandidateAiAnalysisButton";
import {
  ApplicationStatusChangeModal,
  ApplicationStatusHistoryDialog,
  type ApplicationStatusOption,
} from "./ApplicationStatusUi";
import { GroupedFilterOptions, GroupedStatusMenuList } from "@/app/admin_recruiter/components/GroupedStatusMenu";
import { groupStatuses, readStatusGroupFields } from "@/lib/jobs/application-statuses/groups";
import { CandidateRowActionsMenu } from "./CandidateRowActionsMenu";
import { MatchScoreCell, RequirementOutcomeCountCell, FitBandCell } from "./MatchAnalysisPanel";
import UpdateResumeModal from "./UpdateResumeModal";
import {
  AssignRecruiterModal,
  type AssignableTeamMember,
} from "@/app/admin_recruiter/candidates/AssignRecruiterModal";
import {
  listingRequirementOutcomeCounts,
  type ListingRequirementOutcomeCounts,
} from "@/lib/jobs/match-analysis/workspace";
import { listingDisplayFitBand } from "@/lib/jobs/match-analysis/progression";
import type { AnalysisMode } from "@/lib/jobs/match-analysis/schema";
import { useMatchAnalysisProvider } from "@/app/admin_recruiter/applications/MatchAnalysisModelSelect";
import {
  describeBulkMatchAnalysisOutcome,
  partitionMatchAnalysisTargets,
  postBulkMatchAnalysis,
  type BulkMatchAnalysisItem,
} from "@/lib/admin/bulk-match-analysis";
import { countUniqueMultiJobApplicants } from "@/lib/admin/multi-job-applicants";
import { JobPublicViewLink } from "@/app/admin_recruiter/jobs/JobPublicViewLink";
import AddCandidateModal from "./AddCandidateModal";
import { matchesApplicationListSearch } from "@/lib/admin/candidate-list-search";
import {
  adjustApplicationListBucketsForStatusMove,
  bestPipelineStatusId,
  tabCountsFromBuckets,
  type ApplicationListBucket,
} from "@/lib/admin/staff-application-list-query";
import { filterApplicationStatusesForSource } from "@/lib/jobs/msp-submission";
import { useSeededTenantEdition } from "@/lib/admin/hooks/use-staff-module-access";
import { workTypeForEdition } from "@/lib/admin/candidate-profile-view";

type ApplicationStatus = string;

type ApplicationTab = "all" | "analyzed" | string;

const ANALYZED_APPLICANTS_TAB = "analyzed";

export type ApplicationRow = {
  id: string;
  status: ApplicationStatus | string;
  status_id?: string | null;
  statusName?: string | null;
  statusNote?: string | null;
  /** How the application was created: applicant | admin. */
  source?: string | null;
  created_at: string;
  submitted_at: string | null;
  updated_at?: string | null;
  job_requisition_id: string;
  workflow_id: string;
  applicant_workflow_instance_id: string;
  worker_id?: string | null;
  appliedJobCount?: number | null;
  workflow_phase?: string | null;
  ai_match_status?: string | null;
  ai_match_score?: number | null;
  ai_match_category?: string | null;
  ai_match_action?: string | null;
  ai_match_readiness?: string | null;
  ai_match_display_category?: string | null;
  ai_match_stage?: string | null;
  ai_analyzed_at?: string | null;
  ai_requirement_counts?: ListingRequirementOutcomeCounts | null;
  assigned_recruiter_user_id?: string | null;
  assignedRecruiter?: { id: string; name: string; profilePhotoUrl?: string | null } | null;
  application_statuses?:
    | { id?: string; name?: string; system_key?: string | null; color?: string | null }
    | { id?: string; name?: string; system_key?: string | null; color?: string | null }[]
    | null;
  job_requisitions?: Record<string, unknown> | Record<string, unknown>[] | null;
  onboarding_flows?: Record<string, unknown> | Record<string, unknown>[] | null;
  applicant_profiles?: Record<string, unknown> | Record<string, unknown>[] | null;
  worker?: Record<string, unknown> | Record<string, unknown>[] | null;
  work_type?: string | null;
  experience_years?: number | string | null;
  job_role?: string | null;
  applicant_subtitle?: string | null;
  job_role_subtitle?: string | null;
  match_status?: "STRONG" | "REVIEW" | "NOT MATCH" | string | null;
  groupedApplications?: ApplicationRow[];
};

function requirementCountsFromAnalyzePayload(payload: {
  requirementCounts?: ListingRequirementOutcomeCounts | null;
  requirements?: Array<{
    requirement_type?: string;
    status?: string;
    requirement_outcome?: string;
    verification_required?: boolean;
    recruiter_verified?: boolean;
  }>;
}): ListingRequirementOutcomeCounts | null {
  if (payload.requirementCounts) return payload.requirementCounts;
  if (Array.isArray(payload.requirements) && payload.requirements.length) {
    return listingRequirementOutcomeCounts(
      payload.requirements.map((row) => ({
        requirement_type: String(row.requirement_type ?? ""),
        status: String(row.status ?? ""),
        requirement_outcome: String(row.requirement_outcome ?? ""),
        verification_required: Boolean(row.verification_required),
        recruiter_verified: Boolean(row.recruiter_verified),
      }))
    );
  }
  return null;
}

type JobHeader = {
  id: string;
  public_title: string | null;
  location: string | null;
  facility: string | null;
  facility_name: string | null;
  status?: string | null;
  internal_requisition_number?: string | null;
  created_at?: string | null;
  published_at?: string | null;
  shift_type?: string | null;
  schedule?: string | null;
  source_type?: string | null;
};

type JobOption = {
  id: string;
  public_title: string | null;
  location: string | null;
  facility: string | null;
  facility_name: string | null;
  status?: string;
  internal_requisition_number?: string | null;
  created_at?: string | null;
  published_at?: string | null;
  shift_type?: string | null;
  schedule?: string | null;
};

const PAGE_SIZE_OPTIONS = [10, 20, 50];

const FORM_SURFACE_CLASS = "rounded-lg border border-[#CBD5E1] bg-white";
const FILTER_SELECT_CLASS = `${FORM_SURFACE_CLASS} h-8 cursor-pointer appearance-none bg-[length:12px_12px] bg-[right_10px_center] bg-no-repeat px-2.5 pr-8 text-sm font-normal leading-6 text-[#334155] hover:bg-zinc-50 focus:border-[color:var(--brand-primary)] focus:outline-none focus:ring-0`;
const FILTER_SELECT_CHEVRON = {
  backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5L6 7.5L9 4.5" stroke="#94A3B8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  )}")`,
} as const;

const STATUS_DROPDOWN_WIDTH = 240;
const STATUS_DROPDOWN_ESTIMATED_HEIGHT = 420;

function StatusDropdownPortal({
  options,
  currentStatusId,
  anchor,
  busy,
  onClose,
  onSelect,
}: {
  options: ApplicationStatusOption[];
  currentStatusId: string | null;
  anchor: HTMLElement;
  busy: boolean;
  onClose: () => void;
  onSelect: (option: ApplicationStatusOption) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });

  const updatePosition = useCallback(() => {
    const rect = anchor.getBoundingClientRect();
    let top = rect.bottom + 4;
    if (top + STATUS_DROPDOWN_ESTIMATED_HEIGHT > window.innerHeight - 8) {
      top = Math.max(8, rect.top - STATUS_DROPDOWN_ESTIMATED_HEIGHT - 4);
    }
    setStyle({
      position: "fixed",
      top,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - STATUS_DROPDOWN_WIDTH - 8)),
      width: STATUS_DROPDOWN_WIDTH,
      visibility: "visible",
    });
  }, [anchor]);

  useLayoutEffect(() => {
    updatePosition();
  }, [updatePosition]);

  useEffect(() => {
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [updatePosition]);

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (anchor.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      onClose();
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [anchor, onClose]);

  if (typeof document === "undefined") return null;

  const selectable = options.filter((option) => option.id !== currentStatusId);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      style={style}
      className="z-[200] max-h-72 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white py-1 text-left shadow-lg"
    >
      {selectable.length === 0 ? (
        <p className="px-3 py-2 text-sm text-[#94A3B8]">No other statuses</p>
      ) : (
        <GroupedStatusMenuList
          options={selectable}
          renderOption={(option) => (
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => {
                onSelect(option);
                onClose();
              }}
              className="flex w-full items-center px-3 py-2 text-left text-sm text-[#334155] hover:bg-[#F8FAFC] disabled:opacity-50"
            >
              {option.name}
            </button>
          )}
        />
      )}
    </div>,
    document.body
  );
}

function one(value: Record<string, unknown> | Record<string, unknown>[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? {} : value ?? {};
}

function formatJobLocation(job: JobHeader | null, fallbackJob?: Record<string, unknown>): string {
  if (job) {
    return (
      job.location?.trim() ||
      job.facility_name?.trim() ||
      job.facility?.trim() ||
      "—"
    );
  }
  if (!fallbackJob) return "—";
  return (
    String(fallbackJob.location ?? "").trim() ||
    String(fallbackJob.facility_name ?? "").trim() ||
    String(fallbackJob.facility ?? "").trim() ||
    "—"
  );
}

function jobReference(option: Pick<JobOption, "id" | "internal_requisition_number">): string {
  return option.internal_requisition_number?.trim() || option.id.slice(0, 8).toUpperCase();
}

function jobCompanyName(job: JobHeader | JobOption | null): string {
  if (!job) return "—";
  return job.facility_name?.trim() || job.facility?.trim() || "—";
}

function jobTypeLabel(job: JobHeader | JobOption | null): string {
  if (!job) return "—";
  return job.shift_type?.trim() || job.schedule?.trim() || "—";
}

function toJobHeader(row: Partial<JobHeader> & { id: string }): JobHeader {
  return {
    id: row.id,
    public_title: row.public_title ?? null,
    location: row.location ?? null,
    facility: row.facility ?? null,
    facility_name: row.facility_name ?? null,
    status: row.status ?? null,
    internal_requisition_number: row.internal_requisition_number ?? null,
    created_at: row.created_at ?? null,
    published_at: row.published_at ?? null,
    shift_type: row.shift_type ?? null,
    schedule: row.schedule ?? null,
    source_type: row.source_type ?? null,
  };
}

function oneStatusJoin(
  value:
    | { id?: string; name?: string; system_key?: string | null; color?: string | null }
    | { id?: string; name?: string; system_key?: string | null; color?: string | null }[]
    | null
    | undefined
) {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function rowStatusId(row: ApplicationRow): string | null {
  return applicationRowStatusId(row);
}

function rowStatusName(row: ApplicationRow, options: ApplicationStatusOption[]): string {
  const joined = oneStatusJoin(row.application_statuses);
  return (
    row.statusName?.trim() ||
    joined?.name?.trim() ||
    options.find((option) => option.id === rowStatusId(row))?.name ||
    applicationStatusLabel(row.status)
  );
}

function rowStageName(
  row: ApplicationRow,
  options: ApplicationStatusOption[],
  stageLanes: PreHireStageLaneHint[] = []
): string {
  // 1. Direct statusId lookup in admin's configured stage status lanes
  const sId =
    row.status_id ||
    oneStatusJoin(row.application_statuses)?.id ||
    options.find(
      (o) =>
        o.name.toLowerCase().trim() ===
        (row.statusName?.toLowerCase().trim() || String(row.status || "").toLowerCase().trim())
    )?.id;

  if (sId && stageLanes.length > 0) {
    const fromLanes = resolvePreHireStageNameFromStatusLanes({
      statusId: sId,
      lanes: stageLanes,
      workflowId: row.workflow_id,
    });
    if (fromLanes) return fromLanes;
  }

  // 2. Status name lookup against options in admin stage lanes
  const statusLabel = rowStatusName(row, options).toLowerCase().trim();
  if (statusLabel && stageLanes.length > 0) {
    const matchedOption = options.find((o) => o.name.toLowerCase().trim() === statusLabel);
    if (matchedOption) {
      const fromLanes = resolvePreHireStageNameFromStatusLanes({
        statusId: matchedOption.id,
        lanes: stageLanes,
        workflowId: row.workflow_id,
      });
      if (fromLanes) return fromLanes;
    }
  }

  // 3. Status note / workflow phase if it matches an admin Pre-Hire stage name
  const noteOrPhase = (row.workflow_phase || row.statusNote || "").trim();
  if (noteOrPhase && isPreHireStatusStageName(noteOrPhase)) {
    return noteOrPhase;
  }
  const normPhase = noteOrPhase.toLowerCase();
  if (normPhase.includes("intake")) return "Intake";
  if (normPhase.includes("screen")) return "Screening";
  if (normPhase.includes("interview")) return "Interview";
  if (normPhase.includes("submit") || normPhase.includes("msp")) return "Submission";
  if (normPhase.includes("compliance") || normPhase.includes("verif")) return "Compliance";
  if (normPhase.includes("conditional")) return "Conditional Offer";
  if (normPhase.includes("offer") || normPhase.includes("agree")) return "Offer & Agreement";
  if (normPhase.includes("approv")) return "Approvals";

  // 4. Standard Pre-Hire Status Catalog stage mapping (default catalog in Admin Settings)
  if (
    statusLabel.includes("interview") ||
    statusLabel.includes("qualified") ||
    statusLabel === "interviewing"
  ) {
    return "Interview";
  }
  if (
    statusLabel.includes("screening") ||
    statusLabel.includes("screen") ||
    statusLabel.includes("attempted contact") ||
    statusLabel.includes("phone screen") ||
    statusLabel.includes("under review")
  ) {
    return "Screening";
  }
  if (
    statusLabel.includes("submission") ||
    statusLabel.includes("submit") ||
    statusLabel.includes("msp") ||
    statusLabel.includes("presented to client") ||
    statusLabel.includes("client review") ||
    statusLabel.includes("profile ready")
  ) {
    return "Submission";
  }
  if (
    statusLabel.includes("compliance") ||
    statusLabel.includes("verification") ||
    statusLabel.includes("background") ||
    statusLabel.includes("drug") ||
    statusLabel.includes("license")
  ) {
    return "Compliance";
  }
  if (statusLabel.includes("conditional") || statusLabel.includes("authorization")) {
    return "Conditional Offer";
  }
  if (
    statusLabel.includes("offer") ||
    statusLabel.includes("agreement") ||
    statusLabel.includes("pay rate") ||
    statusLabel.includes("contract")
  ) {
    return "Offer & Agreement";
  }
  if (
    statusLabel.includes("approval") ||
    statusLabel.includes("approvals") ||
    statusLabel.includes("final approval") ||
    statusLabel.includes("selected") ||
    statusLabel.includes("hired")
  ) {
    return "Approvals";
  }
  if (
    statusLabel.includes("new") ||
    statusLabel.includes("applied") ||
    statusLabel.includes("intake") ||
    statusLabel.includes("contact") ||
    statusLabel.includes("resume") ||
    statusLabel.includes("document")
  ) {
    return "Intake";
  }

  // 5. Hire-journey / AI Match stage
  if (row.ai_match_stage && isPreHireStatusStageName(row.ai_match_stage)) {
    return row.ai_match_stage;
  }

  return "Intake";
}

function rowCurrentStage(
  row: ApplicationRow,
  options: ApplicationStatusOption[],
  stageLanes: PreHireStageLaneHint[] = []
) {
  const stageName = rowStageName(row, options, stageLanes);
  return {
    ...applicationCurrentStageMeta(row.status),
    label: stageName,
  };
}

function rowStatusDotColor(row: ApplicationRow, options: ApplicationStatusOption[]): string | null {
  const joined = oneStatusJoin(row.application_statuses);
  const fromJoin = typeof joined?.color === "string" ? joined.color.trim() : "";
  if (fromJoin) return fromJoin;
  const fromOption = options.find((option) => option.id === rowStatusId(row))?.color?.trim();
  return fromOption || null;
}

function isRowArchived(row: ApplicationRow, options: ApplicationStatusOption[]): boolean {
  return isApplicationRowArchived(row, options);
}

function matchesTab(
  row: ApplicationRow,
  tab: ApplicationTab,
  options: ApplicationStatusOption[]
): boolean {
  if (tab === "closed") {
    return isClosedPipelineApplication(row);
  }
  if (tab === "in_process" || tab === "in-process") {
    return isInProcessPipelineApplication(row);
  }
  if (tab === ANALYZED_APPLICANTS_TAB || tab === "analyzed-applicants") {
    return isAnalyzedJobApplication(row);
  }
  return matchesApplicationStatusTab(row, tab, options);
}

/** Resolve ?tab= from status id, system key, or name slug (e.g. submitted-for-msp-review). */
function resolveApplicationTabParam(
  tabParam: string,
  options: ApplicationStatusOption[]
): ApplicationTab {
  const raw = tabParam.trim();
  if (!raw || raw === "all") return "all";
  if (raw === "closed") return "closed";
  if (raw === "in_process" || raw === "in-process") return "in_process";
  if (raw === ANALYZED_APPLICANTS_TAB || raw === "analyzed-applicants") return ANALYZED_APPLICANTS_TAB;

  const byId = options.find((option) => option.id === raw);
  if (byId) return byId.id;

  const byKey = options.find((option) => option.systemKey === raw);
  if (byKey) return byKey.id;

  const slug = raw.toLowerCase();
  const nameSlugOf = (name: string) =>
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const byNameSlug = options.find(
    (option) => nameSlugOf(option.name) === slug || option.name.trim().toLowerCase() === slug
  );
  if (byNameSlug) return byNameSlug.id;

  const submissionAlias =
    slug === "submitted-to-msp"
      ? "submitted-for-msp-review"
      : slug === "submitted-for-msp-review"
        ? "submitted-to-msp"
        : null;
  if (submissionAlias) {
    const alias = options.find((option) => nameSlugOf(option.name) === submissionAlias);
    if (alias) return alias.id;
  }

  return raw;
}

function formatTimeAgo(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const diffMs = Math.max(0, Date.now() - date.getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}

function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const days = Math.floor(Math.max(0, Date.now() - date.getTime()) / 86400000);
  if (days >= 7) {
    return date.toLocaleDateString("en-US", { timeZone: "America/New_York",  month: "long", day: "numeric", year: "numeric" });
  }
  return formatTimeAgo(iso);
}

function formatApplicationDate(iso: string | null | undefined): { relative: string; absolute: string } {
  if (!iso) return { relative: "—", absolute: "" };
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { relative: "—", absolute: "" };
  return {
    relative: formatTimeAgo(iso),
    absolute: date.toLocaleDateString("en-US", { timeZone: "America/New_York", 
      month: "long",
      day: "numeric",
      year: "numeric",
    }),
  };
}

function formatActivity(row: ApplicationRow): string {
  const when = row.updated_at || row.submitted_at || row.created_at;
  const relative = formatRelativeTime(when);
  if (row.status === "submitted" || row.status === "new") return `New Applicant • ${relative}`;
  return `${relative} • ${new Date(when).toLocaleDateString("en-US", { timeZone: "America/New_York", 
    month: "long",
    day: "numeric",
    year: "numeric",
  })}`;
}

const ACTION_TOAST_DURATION_MS = 4000;

function statusChangeSuccessMessage(
  systemKey: string | null,
  statusName: string,
  candidateName: string
): string {
  switch (systemKey) {
    case "hired":
      return `${candidateName} marked as hired successfully`;
    case "rejected":
      return `${candidateName} marked as rejected`;
    case "undecided":
      return `${candidateName} marked as undecided`;
    case "shortlisted":
      return `${candidateName} shortlisted successfully`;
    case "interviewing":
      return `${candidateName} moved to interviewing`;
    case "reviewing":
      return `${candidateName} moved to reviewing`;
    case "new":
      return `${candidateName} moved to new`;
    default:
      return `${candidateName} status updated to ${statusName}`;
  }
}

function applicantName(row: ApplicationRow): string {
  return resolveApplicationApplicantName(row);
}

function applicantEmail(row: ApplicationRow): string {
  return resolveApplicationApplicantEmail(row);
}

function applicationJobTitle(row: ApplicationRow): string {
  return (
    String(one(row.job_requisitions).public_title ?? "").trim() ||
    row.job_role?.trim() ||
    "Untitled job"
  );
}

type DeleteJobChoice = {
  applicationId: string;
  jobTitle: string;
};

function applicantLocation(row: ApplicationRow): string {
  return resolveApplicationApplicantLocation(row);
}

function applicantPhone(row: ApplicationRow): string {
  return formatPhoneForDisplay(resolveApplicationApplicantPhone(row));
}

function rowWorkType(row: ApplicationRow): string {
  if (row.work_type?.trim()) return row.work_type.trim();
  const raw = String(one(row.job_requisitions).employment_type ?? "").trim();
  if (!raw) return "";
  const upper = raw.toUpperCase();
  if (upper.includes("1099") || upper.includes("CONTRACT")) return "1099";
  if (upper.includes("W2") || upper.includes("W-2")) return "W2";
  return raw;
}

function experienceLabel(row: ApplicationRow): string {
  if (row.applicant_subtitle) return row.applicant_subtitle;
  const years = row.experience_years;
  if (years == null || years === "") return "";
  const numeric = Number(years);
  if (!Number.isFinite(numeric)) return `${years} experience`;
  return `${numeric} yr${numeric === 1 ? "" : "s"} experience`;
}

/** MSP end client (job form Contract Group / Client → msp_name). Non-MSP or empty → "". */
function applicationClientName(row: ApplicationRow): string {
  const job = one(row.job_requisitions);
  const source = String(job.source_type ?? "").trim().toLowerCase();
  if (source !== "msp") return "";
  return String(job.msp_name ?? "").trim();
}

/** Split name for edit fields — worker is authoritative after Match Analysis edits; profile is fallback. */
function applicantNameParts(row: ApplicationRow): { firstName: string; lastName: string } {
  const profile = one(row.applicant_profiles);
  const worker = one(row.worker ?? null);
  const workerFirst = String(worker.first_name ?? "").trim();
  const workerLast = String(worker.last_name ?? "").trim();
  if (workerFirst || workerLast) {
    return { firstName: workerFirst, lastName: workerLast };
  }
  return {
    firstName: String(profile.first_name ?? "").trim(),
    lastName: String(profile.last_name ?? "").trim(),
  };
}

function workflowName(row: ApplicationRow): string {
  return String(one(row.onboarding_flows).name ?? row.workflow_id);
}

export type ApplicationsInitialData = {
  applications?: unknown[]; paged?: boolean; total?: number;
  buckets?: ApplicationListBucket[]; locations?: string[]; workflows?: string[]; stages?: string[];
  multiJobApplicantCount?: number; scopeUnanalyzedCount?: number; analyzedCount?: number;
};

function initialListMeta(payload: ApplicationsInitialData): {
    paged: boolean;
    total: number;
    buckets: ApplicationListBucket[];
    locations: string[];
    workflows: string[];
    stages: string[];
    multiJobApplicantCount: number;
    scopeUnanalyzedCount: number;
    analyzedCount: number;
  } {
  const applications = payload.applications ?? [];
  return {
  paged: Boolean(payload.paged),
  total: Number(payload.total ?? applications.length),
  buckets: Array.isArray(payload.buckets) ? payload.buckets : [],
  locations: Array.isArray(payload.locations) ? payload.locations.map(String) : [],
  workflows: Array.isArray(payload.workflows) ? payload.workflows.map(String) : [],
  stages: Array.isArray(payload.stages) ? payload.stages.map(String) : [],
  multiJobApplicantCount: Number(payload.multiJobApplicantCount ?? 0),
  scopeUnanalyzedCount: Number(payload.scopeUnanalyzedCount ?? 0),
  analyzedCount: Number(payload.analyzedCount ?? 0),
  };
}

  function JobApplicationsClient({ initialData = null }: { initialData?: ApplicationsInitialData | null }) {
  const screenFetch = useScreenFetch();
  const branding = useTenantBranding();
  const brandStyle = brandingToCssVars(branding) as CSSProperties;
  const primaryColor = branding.primaryHex || BRAAS_PRIMARY;
  const router = useRouter();
  const isSmb = useSeededTenantEdition() === "smb";
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const jobMenuRef = useRef<HTMLDivElement>(null);

  const jobId = searchParams.get("jobId")?.trim() ?? "";
  const [analysisProvider, setAnalysisProvider] = useMatchAnalysisProvider();
  const [rows, setRows] = useScreenState<ApplicationRow[]>("JobApplicationsClient.rows", (initialData?.applications ?? []) as ApplicationRow[], true, Boolean(initialData));
  const [listMeta, setListMeta] = useScreenState<{
    paged: boolean;
    total: number;
    buckets: ApplicationListBucket[];
    locations: string[];
    workflows: string[];
    stages: string[];
    multiJobApplicantCount: number;
    scopeUnanalyzedCount: number;
    analyzedCount: number;
  }>("JobApplicationsClient.listMeta", initialData ? initialListMeta(initialData) : {
    paged: false,
    total: 0,
    buckets: [],
    locations: [],
    workflows: [],
    stages: [],
    multiJobApplicantCount: 0,
    scopeUnanalyzedCount: 0,
    analyzedCount: 0,
  }, true, Boolean(initialData));
  const initialPageAvailable = useRef(Boolean(initialData));
  const [job, setJob] = useScreenState<JobHeader | null>("JobApplicationsClient.job", null, true);
  const [publicJobPath, setPublicJobPath] = useState<string | null>(null);
  const [jobOptions, setJobOptions] = useScreenState<JobOption[]>("JobApplicationsClient.jobOptions", [], true);
  const [jobMenuOpen, setJobMenuOpen] = useState(false);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobSearch, setJobSearch] = useScreenState("JobApplicationsClient.jobSearch", "");
  const [jobStatusFilter, setJobStatusFilter] = useScreenState("JobApplicationsClient.jobStatusFilter", "");
  const [jobLocationFilter, setJobLocationFilter] = useScreenState("JobApplicationsClient.jobLocationFilter", "");
  const [jobSortBy, setJobSortBy] = useScreenState<"newest" | "oldest">("JobApplicationsClient.jobSortBy", "newest");
  const [loading, setLoading] = useScreenLoading(!initialData, "JobApplicationsClient.rows");
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useScreenState<ApplicationTab>("JobApplicationsClient.activeTab", () => {
    return searchParams.get("tab")?.trim() || "all";
  });
  const statusTabsScrollRef = useRef<HTMLElement>(null);
  const activeStatusTabRef = useRef<HTMLButtonElement>(null);
  const [editColumnsOpen, setEditColumnsOpen] = useState(false);
  const [editFiltersOpen, setEditFiltersOpen] = useState(false);
  const [listColumnOrder, setListColumnOrder] = useState<ApplicationColumnId[]>([
    ...DEFAULT_APPLICATION_COLUMNS,
  ]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [listSort, setListSort] = useScreenState<ApplicationListSortState>("JobApplicationsClient.listSort", EMPTY_APPLICATION_LIST_SORT);
  const sortBy = applicationToolbarSortBy(listSort);
  const [locationFilter, setLocationFilter] = useScreenState("JobApplicationsClient.locationFilter", "");
  const [page, setPage] = useScreenState("JobApplicationsClient.page", 1);
  const [pageSize, setPageSize] = useScreenState("JobApplicationsClient.pageSize", 10);
  const [candidateSearchQuery, setCandidateSearchQuery] = useScreenState("JobApplicationsClient.candidateSearchQuery", "");
  const [debouncedCandidateSearchQuery, setDebouncedCandidateSearchQuery] = useScreenState("JobApplicationsClient.debouncedCandidateSearchQuery", "");
  const [keywordQuery, setKeywordQuery] = useScreenState("JobApplicationsClient.keywordQuery", "");
  const APPLICATIONS_SEARCH_DEBOUNCE_MS = 300;
  const [roleFilter, setRoleFilter] = useScreenState("JobApplicationsClient.roleFilter", "");
  const [clientFilter, setClientFilter] = useScreenState("JobApplicationsClient.clientFilter", "");
  const [matchFilter, setMatchFilter] = useScreenState("JobApplicationsClient.matchFilter", "");
  const [ownerFilter, setOwnerFilter] = useScreenState("JobApplicationsClient.ownerFilter", "");
  const [metricTimeframes, setMetricTimeframes] = useScreenState<{
    total: TimeframeKey;
    shortlisted: TimeframeKey;
    review: TimeframeKey;
    hired: TimeframeKey;
  }>("JobApplicationsClient.metricTimeframes", {
    total: "all_time",
    shortlisted: "30_days",
    review: "30_days",
    hired: "30_days",
  });
  const [metricsLoading, setMetricsLoading] = useState(true);
  const [metricsTimeframesData, setMetricsTimeframesData] = useScreenState<Record<
    string,
    { total: number; shortlisted: number; review: number; hired: number }
  > | null>("JobApplicationsClient.metricsTimeframesData", null, true);
  const [viewMode, setViewMode] = useScreenState<"table" | "grid">("JobApplicationsClient.viewMode", "table");
  const [listingStatusFilter, setListingStatusFilter] = useScreenState("JobApplicationsClient.listingStatusFilter", "");
  const [listingJobFilter, setListingJobFilter] = useScreenState("JobApplicationsClient.listingJobFilter", "");
  const [listingStageFilter, setListingStageFilter] = useScreenState("JobApplicationsClient.listingStageFilter", "");
  const [evaluationFilter, setEvaluationFilter] = useScreenState("JobApplicationsClient.evaluationFilter", "");
  const [workflowFilter, setWorkflowFilter] = useScreenState("JobApplicationsClient.workflowFilter", "");
  const [matchScoreFilter, setMatchScoreFilter] = useScreenState(
    "JobApplicationsClient.matchScoreFilter", () => searchParams.get("matchScore")?.trim() || ""
  );
  const [dateAppliedFilter, setDateAppliedFilter] = useScreenState("JobApplicationsClient.dateAppliedFilter", "");
  const [skillsFilter, setSkillsFilter] = useScreenState<string[]>("JobApplicationsClient.skillsFilter", []);
  const [highlightMultiJobApplicants, setHighlightMultiJobApplicants] = useScreenState("JobApplicationsClient.highlightMultiJobApplicants", false);
  const [jobsPopover, setJobsPopover] = useState<{
    key: string;
    anchor: HTMLElement;
    name: string;
    applications: ApplicationRow[];
    loading: boolean;
  } | null>(null);
  const [rowActionsMenu, setRowActionsMenu] = useState<{
    rowId: string;
    anchor: HTMLElement;
  } | null>(null);
  const [statusMenu, setStatusMenu] = useState<{
    rowId: string;
    anchor: HTMLElement;
  } | null>(null);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [statusOptions, setStatusOptions] = useScreenState<ApplicationStatusOption[]>("JobApplicationsClient.statusOptions", [], true);
  const [stageLanes, setStageLanes] = useScreenState<PreHireStageLaneHint[]>("JobApplicationsClient.stageLanes", [], true);
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    applicationId: string;
    fromLabel: string;
    toOption: ApplicationStatusOption;
  } | null>(null);
  const [statusChangeNote, setStatusChangeNote] = useState("");
  const [historyDialog, setHistoryDialog] = useState<{
    applicationId: string;
    candidateName: string;
  } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyEntries, setHistoryEntries] = useScreenState<
    Array<{
      id: string;
      fromStatus: { id: string | null; name: string | null };
      toStatus: { id: string | null; name: string };
      note: string | null;
      changedBy: { id: string | null; name: string | null };
      changedAt: string;
    }>
  >("JobApplicationsClient.historyEntries", [], true);
  const [matchAnalyzingId, setMatchAnalyzingId] = useState<string | null>(null);
  const [bulkAnalyzingIds, setBulkAnalyzingIds] = useState<Set<string>>(new Set());
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);
  const [deleteJobChoices, setDeleteJobChoices] = useState<DeleteJobChoice[]>([]);
  const [deleteSelectedApplicationId, setDeleteSelectedApplicationId] = useState("");
  const [deleteAllForCandidate, setDeleteAllForCandidate] = useState(false);
  const [deleteScopeLoading, setDeleteScopeLoading] = useState(false);
  const [deleteCandidateLabel, setDeleteCandidateLabel] = useState("");
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [pendingArchiveIds, setPendingArchiveIds] = useState<string[]>([]);
  const [pendingArchiveLabel, setPendingArchiveLabel] = useState("this candidate");
  /** Sync lock so sequential bulk archives are not blocked by stale React state. */
  const statusBusyIdRef = useRef<string | null>(null);
  const [actionTargetRowId, setActionTargetRowId] = useState<string | null>(null);
  const [messageOpen, setMessageOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [interviewSubmitting, setInterviewSubmitting] = useState(false);
  const [interviewError, setInterviewError] = useState<string | null>(null);
  const [updateResumeApplicationId, setUpdateResumeApplicationId] = useState<string | null>(null);
  const [resumeSuccessOpen, setResumeSuccessOpen] = useState(false);
  const [resumeErrorOpen, setResumeErrorOpen] = useState(false);
  const [resumeErrorMessage, setResumeErrorMessage] = useState("");
  const [addCandidateOpen, setAddCandidateOpen] = useState(false);
  const [importCandidatesOpen, setImportCandidatesOpen] = useState(false);
  const [applicationsRefreshNonce, setApplicationsRefreshNonce] = useState(0);
  const [claimConfirmOpen, setClaimConfirmOpen] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);
  const [assignRecruiterTarget, setAssignRecruiterTarget] = useState<ApplicationRow | null>(null);
  const [assignRecruiterMembers, setAssignRecruiterMembers] = useState<AssignableTeamMember[]>([]);
  const [assignRecruiterMembersLoading, setAssignRecruiterMembersLoading] = useState(false);
  const [assignRecruiterBusy, setAssignRecruiterBusy] = useState(false);
  const [assignRecruiterError, setAssignRecruiterError] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const { userId: currentUserId, displayName: currentUserName } = useAdminHeaderData();

  useEffect(() => {
    setListColumnOrder(loadApplicationColumnOrder());
  }, []);

  useEffect(() => {
    if (!jobId && initialPageAvailable.current) return;
    setSelectedIds(new Set());
    setLocationFilter("");
    setPage(1);
    setCandidateSearchQuery("");
    setDebouncedCandidateSearchQuery("");
    setListingStatusFilter("");
    setListingJobFilter("");
    setListingStageFilter("");
    setEvaluationFilter("");
    setWorkflowFilter("");
    setMatchScoreFilter("");
    setDateAppliedFilter("");
    setSkillsFilter((current) => current.length ? [] : current);
    setRowActionsMenu(null);
    setStatusMenu(null);
    setStatusBusyId(null);
    setPendingStatusChange(null);
    setStatusChangeNote("");
    setHistoryDialog(null);
    setRows([]);
    setLoading(true);
    if (!jobId) {
      setJob(null);
      setError("");
      return;
    }
    setJob((current) => (current?.id === jobId ? current : null));
  }, [jobId, setCandidateSearchQuery, setDateAppliedFilter, setDebouncedCandidateSearchQuery, setEvaluationFilter, setJob, setListingJobFilter, setListingStageFilter, setListingStatusFilter, setLoading, setLocationFilter, setMatchScoreFilter, setPage, setRows, setSkillsFilter, setWorkflowFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedCandidateSearchQuery(candidateSearchQuery.trim());
    }, APPLICATIONS_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [candidateSearchQuery, setDebouncedCandidateSearchQuery]);

  useEffect(() => {
    const tabParam = searchParams.get("tab")?.trim() || "all";
    if (tabParam === "all") {
      setActiveTab("all");
      return;
    }
    if (statusOptions.length === 0) {
      setActiveTab(tabParam);
      return;
    }
    setActiveTab(resolveApplicationTabParam(tabParam, statusOptions));
  }, [searchParams, statusOptions, setActiveTab]);

  useEffect(() => {
    const next = searchParams.get("matchScore")?.trim() || "";
    setMatchScoreFilter((current) => (current === next ? current : next));
  }, [searchParams, setMatchScoreFilter]);

  useEffect(() => {
    // Header search deep-links with ?q=; only apply when present so tab URL updates don't wipe local typing.
    const next = searchParams.get("q")?.trim() || "";
    if (!next) return;
    setCandidateSearchQuery((current) => (current === next ? current : next));
    setDebouncedCandidateSearchQuery((current) => (current === next ? current : next));
  }, [searchParams, setCandidateSearchQuery, setDebouncedCandidateSearchQuery]);

  useEffect(() => {
    void (async () => {
      try {
        const [statusRes, stageRes] = await Promise.all([
          screenFetch("/api/admin/application-statuses?activeOnly=1", { cache: "no-store" }),
          screenFetch("/api/admin/application-status-stage-assignments", { cache: "no-store" }),
        ]);
        const statusPayload = await statusRes.json().catch(() => ({}));
        const stagePayload = await stageRes.json().catch(() => ({}));

        if (statusRes.ok && Array.isArray(statusPayload.statuses)) {
          setStatusOptions(
            (statusPayload.statuses as Array<Record<string, unknown>>).map((row) => ({
              id: String(row.id),
              name: String(row.name),
              systemKey: (row.systemKey as string | null) ?? null,
              color: (row.color as string | null) ?? null,
              sortOrder: Number(row.sortOrder ?? 0),
              ...readStatusGroupFields(row),
            }))
          );
        }

        if (stageRes.ok && Array.isArray(stagePayload.lanes)) {
          setStageLanes(
            stagePayload.lanes
              .filter(
                (row: Record<string, unknown>) =>
                  typeof row.stageName === "string" && typeof row.statusId === "string"
              )
              .map((row: Record<string, unknown>) => ({
                stageName: String(row.stageName),
                statusId: String(row.statusId),
                lane: String(row.lane || "happy_path") as "happy_path" | "alternate" | "closed",
                sortOrder: Number(row.sortOrder ?? 0),
                workflowId: typeof row.workflowId === "string" ? row.workflowId : null,
              }))
          );
        }
      } catch {
        setStatusOptions([]);
        setStageLanes([]);
      }
    })();
  }, [screenFetch, setStageLanes, setStatusOptions]);

  useEffect(() => {
    if (!jobMenuOpen) return;
    function closeJobMenu() {
      setJobMenuOpen(false);
      setJobSearch("");
    }
    function onPointerDown(event: MouseEvent) {
      if (!jobMenuRef.current?.contains(event.target as Node)) {
        closeJobMenu();
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") closeJobMenu();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [jobMenuOpen, setJobSearch]);

  const loadJobOptions = useCallback(async () => {
    setJobsLoading(true);
    try {
      const response = await screenFetch("/api/admin/jobs", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Failed to load jobs");
      setJobOptions((payload.jobs ?? []) as JobOption[]);
    } catch {
      setJobOptions([]);
    } finally {
      setJobsLoading(false);
    }
  }, [screenFetch, setJobOptions]);
  useScreenRefresh(loadJobOptions);

  useEffect(() => {
    void loadJobOptions();
  }, [loadJobOptions]);

  const selectJob = useCallback(
    (nextJob: JobOption) => {
      setJob(toJobHeader(nextJob));
      setRows([]);
      setSelectedIds(new Set());
      setLocationFilter("");
      setJobSearch("");
      setJobMenuOpen(false);
      setLoading(true);

      const params = new URLSearchParams(searchParams.toString());
      params.set("jobId", nextJob.id);
      router.replace(`${pathname}?${params.toString()}`);
    },
    [pathname, router, searchParams, setJob, setJobSearch, setLoading, setLocationFilter, setRows]
  );

  const selectAllJobs = useCallback(() => {
    setJob(null);
    setRows([]);
    setSelectedIds(new Set());
    setLocationFilter("");
    setJobSearch("");
    setJobMenuOpen(false);
    setLoading(true);

    const params = new URLSearchParams(searchParams.toString());
    params.delete("jobId");
    router.replace(params.toString() ? `${pathname}?${params.toString()}` : pathname);
  }, [pathname, router, searchParams, setJob, setJobSearch, setLoading, setLocationFilter, setRows]);

  const handleViewAllMultiJobApplicants = useCallback(() => {
    setHighlightMultiJobApplicants(true);
    setActiveTab("all");
    setJob(null);
    setRows([]);
    setSelectedIds(new Set());
    setLocationFilter("");
    setJobMenuOpen(false);
    setLoading(true);

    const params = new URLSearchParams(searchParams.toString());
    params.delete("jobId");
    params.delete("tab");
    router.replace(params.toString() ? `${pathname}?${params.toString()}` : pathname);
  }, [pathname, router, searchParams, setActiveTab, setHighlightMultiJobApplicants, setJob, setLoading, setLocationFilter, setRows]);

  const clearJobDropdownFilters = useCallback(() => {
    setJobSearch("");
    setJobStatusFilter("");
    setJobLocationFilter("");
    setJobSortBy("newest");
  }, [setJobLocationFilter, setJobSearch, setJobSortBy, setJobStatusFilter]);

  const resolvedActiveTab = useMemo(
    () => resolveApplicationTabParam(String(activeTab), statusOptions),
    [activeTab, statusOptions]
  );

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    async function run() {
      const requestJobId = jobId;
      const tab = resolvedActiveTab;
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", String(pageSize));
      params.set("tzOffset", String(new Date().getTimezoneOffset()));
      params.set("sort", listSort.column ?? "evaluation");
      params.set("sortDir", listSort.direction);
      if (requestJobId) params.set("jobId", requestJobId);
      if (matchScoreFilter) params.set("matchScore", matchScoreFilter);
      if (skillsFilter.length) params.set("skills", skillsFilter.join(","));
      if (tab !== "all") params.set("tab", tab);
      if (debouncedCandidateSearchQuery.trim()) {
        params.set("q", debouncedCandidateSearchQuery.trim());
      } else if (keywordQuery.trim()) {
        params.set("q", keywordQuery.trim());
      }
      if (
        roleFilter &&
        roleFilter !== "All" &&
        roleFilter !== "All jobs" &&
        roleFilter !== "All Jobs" &&
        roleFilter !== "All Roles" &&
        roleFilter !== "All IT"
      ) {
        const matchedJob = jobOptions.find(
          (j) => j.public_title?.trim().toLowerCase() === roleFilter.trim().toLowerCase()
        );
        if (matchedJob && !listingJobFilter) {
          params.set("listingJobId", matchedJob.id);
        }
      }
      if (matchFilter && matchFilter !== "All" && !matchScoreFilter) {
        const norm = matchFilter.toLowerCase();
        if (norm.includes("strong")) params.set("matchScore", "70_100");
        else if (norm.includes("review")) params.set("matchScore", "40_69");
        else if (norm.includes("not match") || norm.includes("low")) params.set("matchScore", "under_50");
      }
      if (locationFilter) params.set("location", locationFilter);
      if (listingStatusFilter) params.set("statusId", listingStatusFilter);
      if (listingJobFilter) params.set("listingJobId", listingJobFilter);
      if (listingStageFilter) params.set("stage", listingStageFilter);
      if (evaluationFilter) params.set("evaluation", evaluationFilter);
      if (workflowFilter) params.set("workflow", workflowFilter);
      if (dateAppliedFilter) params.set("dateApplied", dateAppliedFilter);
      if (highlightMultiJobApplicants) params.set("multiJob", "1");
      const seedParams = new URLSearchParams(params);
      seedParams.delete("tzOffset"); // No date filter on the default page, so timezone cannot affect its rows.
      if (initialPageAvailable.current && applicationsRefreshNonce === 0 &&
          seedParams.toString() === "page=1&pageSize=10&sort=evaluation&sortDir=desc") return;
      initialPageAvailable.current = false;
      setLoading(true);
      setError("");
      try {
        const response = await screenFetch(`/api/admin/job-applications?${params}`, { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) });
        const payload = await response.json();
        if (cancelled) return;
        if (!response.ok) throw new Error(payload.error || "Failed to load applications");
        const applications = (payload.applications ?? []) as ApplicationRow[];
        setRows(applications);
        setListMeta(initialListMeta(payload));
        setError("");
      } catch (loadError) {
        if (cancelled) return;
        setError(
          loadError instanceof Error && loadError.name === "TimeoutError"
            ? "Loading applicants took too long. Please try again."
            : loadError instanceof Error ? loadError.message : "Failed to load applications"
        );
        setRows([]);
        setListMeta({
          paged: false,
          total: 0,
          buckets: [],
          locations: [],
          workflows: [],
          stages: [],
          multiJobApplicantCount: 0,
          scopeUnanalyzedCount: 0,
          analyzedCount: 0,
        });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [jobId, applicationsRefreshNonce, matchScoreFilter, skillsFilter, page, pageSize, resolvedActiveTab, debouncedCandidateSearchQuery, locationFilter, listingStatusFilter, listingJobFilter, listingStageFilter, evaluationFilter, workflowFilter, dateAppliedFilter, highlightMultiJobApplicants, listSort, roleFilter, clientFilter, matchFilter, ownerFilter, keywordQuery, screenFetch, setListMeta, setLoading, setRows]);

  useEffect(() => {
    let cancelled = false;
    async function loadMetrics() {
      setMetricsLoading(true);
      try {
        const url = jobId
          ? `/api/admin/job-applications/metrics?jobId=${encodeURIComponent(jobId)}`
          : `/api/admin/job-applications/metrics`;
        const res = await screenFetch(url, { cache: "no-store" });
        if (!res.ok) {
          if (!cancelled) setMetricsTimeframesData(null);
          return;
        }
        const payload = (await res.json().catch(() => ({}))) as {
          timeframes?: Record<
            string,
            { total: number; shortlisted: number; review: number; hired: number }
          >;
        };
        if (cancelled) return;
        setMetricsTimeframesData(payload.timeframes ?? null);
      } catch {
        if (!cancelled) setMetricsTimeframesData(null);
      } finally {
        if (!cancelled) setMetricsLoading(false);
      }
    }
    void loadMetrics();
    return () => {
      cancelled = true;
    };
  }, [jobId, applicationsRefreshNonce, screenFetch, setMetricsTimeframesData]);

  const metricTimeframeOptions = useMemo(
    () => buildTimeframeOptionsFromApi(Object.keys(metricsTimeframesData ?? {})),
    [metricsTimeframesData]
  );

  // Keep each card's selected timeframe valid against keys the API actually returned.
  useEffect(() => {
    if (metricTimeframeOptions.length === 0) return;
    const available = new Set(metricTimeframeOptions.map((o) => o.key));
    const fallback =
      available.has("30_days") ? "30_days" : metricTimeframeOptions[0].key;
    setMetricTimeframes((prev) => {
      let changed = false;
      const next = { ...prev };
      (Object.keys(next) as Array<keyof typeof next>).forEach((cardId) => {
        if (!available.has(next[cardId])) {
          next[cardId] = fallback;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [metricTimeframeOptions, setMetricTimeframes]);

  const dynamicMetricsCounts = useMemo(
    () => ({
      total: metricsTimeframesData?.[metricTimeframes.total]?.total ?? 0,
      shortlisted: metricsTimeframesData?.[metricTimeframes.shortlisted]?.shortlisted ?? 0,
      review: metricsTimeframesData?.[metricTimeframes.review]?.review ?? 0,
      hired: metricsTimeframesData?.[metricTimeframes.hired]?.hired ?? 0,
    }),
    [metricsTimeframesData, metricTimeframes]
  );

  function openAddCandidateModal() {
    if (jobId && !isOpenJobRequisitionStatus((job?.id === jobId ? job : jobOptions.find(option => option.id === jobId))?.status)) {
      toast.error("Open this job before adding candidates.");
      return;
    }
    if (!jobId && !jobOptions.some((option) => isOpenJobRequisitionStatus(option.status))) {
      toast.error("Open a job requisition before adding candidates.");
      return;
    }
    // Keep job unbound when none selected so the modal shows the job picker.
    setAddCandidateOpen(true);
  }

  function openMatchExistingCandidateModal() {
    if (!jobId) {
      const openJob = jobOptions.find(option => isOpenJobRequisitionStatus(option.status));
      if (openJob) {
        selectJob(openJob);
        setImportCandidatesOpen(true);
        return;
      }
      toast.error("Open a job requisition before matching candidates.");
      return;
    }
    if (!isOpenJobRequisitionStatus((job?.id === jobId ? job : jobOptions.find(option => option.id === jobId))?.status)) {
      toast.error("Open this job before matching candidates.");
      return;
    }
    setImportCandidatesOpen(true);
  }

  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (!jobId) {
        setJob(null);
        setPublicJobPath(null);
        return;
      }
      try {
        const response = await screenFetch(`/api/admin/jobs/${encodeURIComponent(jobId)}`, {
          cache: "no-store",
        });
        const payload = await response.json();
        if (cancelled) return;
        if (!response.ok) throw new Error(payload.error || "Failed to load job");
        const data = payload.job ?? null;
        setJob(data ? toJobHeader(data) : null);
        setPublicJobPath(
          typeof payload.publicJobPath === "string" ? payload.publicJobPath : null
        );
      } catch {
        if (!cancelled) {
          setJob(null);
          setPublicJobPath(null);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [jobId, screenFetch, setJob]);

  useEffect(() => {
    setPage(1);
    // pageSize is reset together with setPage in onPageSizeChange (BUG-168).
  }, [activeTab, locationFilter, jobId, debouncedCandidateSearchQuery, keywordQuery, roleFilter, clientFilter, matchFilter, ownerFilter, highlightMultiJobApplicants, listingStatusFilter, listingJobFilter, listingStageFilter, evaluationFilter, workflowFilter, matchScoreFilter, dateAppliedFilter, skillsFilter, setPage]);

  useEffect(() => {
    setJobsPopover(null);
  }, [page, jobId, debouncedCandidateSearchQuery]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [page]);

  // Sorting intentionally preserves selection (stable IDs) and does not reset the page.

  function handleSortByChange(value: "newest" | "oldest" | "matchScore" | "matchScoreAsc") {
    setListSort(applicationListSortFromToolbar(value));
  }

  function handleListColumnSort(columnId: string) {
    if (!isApplicationListSortableColumn(columnId)) return;
    setListSort((current) => toggleApplicationListSort(current, columnId));
  }

  function handleClaimCandidates() {
    const eligibleIds = [...selectedIds].filter((id) => {
      const row = rows.find((item) => item.id === id);
      if (!row) return false;
      return isApplicationClaimEligible({
        assignedRecruiterUserId: row.assigned_recruiter_user_id,
        status: row.status,
        currentUserId: currentUserId ?? "",
      }).eligible;
    });
    if (eligibleIds.length === 0) {
      toast("Select eligible unclaimed candidates first.");
      return;
    }
    setClaimError(null);
    setClaimConfirmOpen(true);
  }

  async function confirmClaimCandidates() {
    const eligibleIds = [...selectedIds].filter((id) => {
      const row = rows.find((item) => item.id === id);
      if (!row) return false;
      return isApplicationClaimEligible({
        assignedRecruiterUserId: row.assigned_recruiter_user_id,
        status: row.status,
        currentUserId: currentUserId ?? "",
      }).eligible;
    });
    if (claimBusy || eligibleIds.length === 0) return;
    setClaimBusy(true);
    setClaimError(null);
    try {
      const result = await postClaimApplications(eligibleIds);
      toast.success(result.summary);
      const claimed = new Set(result.claimed);
      const ownerId = result.recruiter?.id ?? currentUserId;
      const ownerName = result.recruiter?.name ?? currentUserName ?? "You";
      if (claimed.size > 0) {
        setRows((current) =>
          current.map((row) =>
            claimed.has(row.id)
              ? {
                  ...row,
                  assigned_recruiter_user_id: ownerId,
                  assignedRecruiter: ownerId
                    ? {
                        id: ownerId,
                        name: ownerName,
                        profilePhotoUrl: row.assignedRecruiter?.profilePhotoUrl ?? null,
                      }
                    : null,
                }
              : row
          )
        );
      }
      setSelectedIds((current) => {
        const next = new Set(current);
        for (const id of [...result.claimed, ...result.already_claimed, ...result.ineligible]) {
          next.delete(id);
        }
        if (result.failed.length === 0 && result.not_found.length === 0) {
          return new Set();
        }
        return next;
      });
      if (result.failed.length === 0 && result.not_found.length === 0) {
        setClaimConfirmOpen(false);
      }
    } catch (err) {
      setClaimError(err instanceof Error ? err.message : "Failed to claim candidates");
    } finally {
      setClaimBusy(false);
    }
  }

  async function openAssignRecruiter(row: ApplicationRow) {
    setAssignRecruiterTarget(row);
    setAssignRecruiterError(null);
    setAssignRecruiterMembersLoading(true);
    try {
      const response = await screenFetch("/api/admin/team-members", {
        credentials: "include",
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        members?: AssignableTeamMember[];
      };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load team members");
      }
      setAssignRecruiterMembers(payload.members ?? []);
    } catch (err) {
      setAssignRecruiterMembers([]);
      setAssignRecruiterError(err instanceof Error ? err.message : "Failed to load team members");
    } finally {
      setAssignRecruiterMembersLoading(false);
    }
  }

  async function confirmAssignRecruiter(assigneeUserId: string | null) {
    if (!assignRecruiterTarget || assignRecruiterBusy) return;
    setAssignRecruiterBusy(true);
    setAssignRecruiterError(null);
    try {
      const response = await screenFetch(
        `/api/admin/job-applications/${encodeURIComponent(assignRecruiterTarget.id)}/assignment`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignedRecruiterUserId: assigneeUserId }),
        }
      );
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        assignedRecruiterUserId?: string | null;
        assignedRecruiter?: { id: string; name: string } | null;
      };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to assign recruiter");
      }
      const nextId = payload.assignedRecruiterUserId ?? null;
      const nextName = payload.assignedRecruiter?.name?.trim() || null;
      setRows((current) =>
        current.map((row) =>
          row.id === assignRecruiterTarget.id
            ? {
                ...row,
                assigned_recruiter_user_id: nextId,
                assignedRecruiter: nextId
                  ? {
                      id: nextId,
                      name: nextName || "Team member",
                      profilePhotoUrl: null,
                    }
                  : null,
              }
            : row
        )
      );
      toast.success(nextName ? `Assigned to ${nextName}` : "Recruiter unassigned");
      setAssignRecruiterTarget(null);
    } catch (err) {
      setAssignRecruiterError(err instanceof Error ? err.message : "Failed to assign recruiter");
    } finally {
      setAssignRecruiterBusy(false);
    }
  }

  const selectedJobOption = useMemo(
    () => jobOptions.find((option) => option.id === jobId) ?? null,
    [jobOptions, jobId]
  );

  const jobDropdownLocations = useMemo(() => {
    const set = new Set<string>();
    for (const option of jobOptions) {
      const loc = formatJobLocation(option);
      if (loc && loc !== "—") set.add(loc);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [jobOptions]);

  const filteredJobOptions = useMemo(() => {
    const query = jobSearch.trim().toLowerCase();
    let next = jobOptions.filter((option) => {
      if (jobStatusFilter && option.status !== jobStatusFilter) return false;
      if (jobLocationFilter) {
        const loc = formatJobLocation(option);
        if (loc !== jobLocationFilter) return false;
      }
      if (query) {
        const title = (option.public_title || "").toLowerCase();
        const ref = jobReference(option).toLowerCase();
        if (!title.includes(query) && !ref.includes(query)) return false;
      }
      return true;
    });
    next = [...next].sort((a, b) => {
      const aTime = new Date(a.created_at || 0).getTime();
      const bTime = new Date(b.created_at || 0).getTime();
      return jobSortBy === "newest" ? bTime - aTime : aTime - bTime;
    });
    return next;
  }, [jobOptions, jobSearch, jobStatusFilter, jobLocationFilter, jobSortBy]);

  const jobTitle =
    job?.public_title?.trim() ||
    selectedJobOption?.public_title?.trim() ||
    (jobId ? "Job" : "All jobs");
  const jobLocation = formatJobLocation(job ?? selectedJobOption);
  const activeJob = job ?? selectedJobOption;
  const applicantsBreadcrumbKey = `applicants:${jobId || "all"}`;
  const resolvedListJobTitle = jobId && jobTitle !== "Job" ? jobTitle : null;
  const rawApplicantsListHref = (() => {
    const query = searchParams.toString();
    return query ? `${pathname}?${query}` : pathname;
  })();
  const applicantsListHref = sanitizeRecruiterHrefForEdition(
    rawApplicantsListHref,
    isSmb ? "smb" : "staffing"
  );

  useEffect(() => {
    if (!isSmb || applicantsListHref === rawApplicantsListHref) return;
    router.replace(applicantsListHref, { scroll: false });
  }, [applicantsListHref, isSmb, rawApplicantsListHref, router]);

  useEffect(() => {
    if (jobId && !resolvedListJobTitle) return;
    recordRecentBreadcrumb({
      key: applicantsBreadcrumbKey,
      label: "Applicants",
      sublabel: resolvedListJobTitle || undefined,
      href: applicantsListHref,
      kind: "applicants",
      replaceGroup: "applicants-list",
    });
  }, [applicantsBreadcrumbKey, applicantsListHref, jobId, resolvedListJobTitle]);
  const jobPostedOn = formatJobPostedOn(activeJob?.published_at || activeJob?.created_at);
  const jobIdLabel = activeJob ? jobReference(activeJob) : "—";
  const jobCompany = jobCompanyName(activeJob);
  const jobType = jobTypeLabel(activeJob);

  const jobScopedStatusOptions = useMemo(() => {
    if (!jobId) {
      return isSmb
        ? filterApplicationStatusesForSource(statusOptions, "Internal")
        : statusOptions;
    }
    return filterApplicationStatusesForSource(statusOptions, job?.source_type);
  }, [isSmb, job?.source_type, jobId, statusOptions]);

  const listingStatusOptions = useMemo(
    () =>
      jobScopedStatusOptions.map((option) => ({
        value: option.id,
        label: option.name,
        sortOrder: option.sortOrder,
        groupName: option.groupName,
        groupDescription: option.groupDescription,
        groupSortOrder: option.groupSortOrder,
        groupSystemKey: option.groupSystemKey,
      })),
    [jobScopedStatusOptions]
  );

  const listingJobOptions = useMemo(
    () =>
      jobOptions.map((option) => ({
        value: option.id,
        label: option.public_title?.trim() || "Untitled job",
      })),
    [jobOptions]
  );

  const listingStageOptions = useMemo(() => {
    if (listMeta.paged && listMeta.stages.length > 0) {
      return listMeta.stages.map((label) => ({ value: label, label }));
    }
    const labels = new Set<string>();
    for (const row of rows) {
      labels.add(rowStageName(row, statusOptions, stageLanes));
    }
    return Array.from(labels)
      .sort((a, b) => a.localeCompare(b))
      .map((label) => ({ value: label, label }));
  }, [rows, statusOptions, stageLanes, listMeta.paged, listMeta.stages]);

  const workflowOptions = useMemo(() => {
    if (listMeta.paged) return listMeta.workflows;
    const labels = new Set<string>();
    for (const row of rows) {
      const name = workflowName(row).trim();
      if (name) labels.add(name);
    }
    return Array.from(labels).sort((a, b) => a.localeCompare(b));
  }, [rows, listMeta.paged, listMeta.workflows]);

  const dynamicRoleOptions = useMemo(() => {
    const set = new Set<string>();
    // All created jobs from /api/admin/jobs (every status), then any titles on current rows.
    for (const job of jobOptions) {
      const title = job.public_title?.trim();
      if (title) set.add(title);
    }
    for (const row of rows) {
      const role = (row.job_role || String(one(row.job_requisitions).public_title ?? "")).trim();
      if (role && role !== "—" && role !== "-") set.add(role);
    }
    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b));
    return ["All jobs", ...sorted];
  }, [jobOptions, rows]);

  const dynamicClientOptions = useMemo(() => {
    const set = new Set<string>();
    // SMB Edition FSD A2: no clients, so the same filter lists job Departments instead.
    if (isSmb) {
      for (const job of jobOptions) {
        const department = String((job as Record<string, unknown>).department ?? "").trim();
        if (department) set.add(department);
      }
      for (const row of rows) {
        const department = String(one(row.job_requisitions).department ?? "").trim();
        if (department) set.add(department);
      }
      return ["All", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
    }
    for (const job of jobOptions) {
      const c = String(
        (job as Record<string, unknown>).facility_name ??
        (job as Record<string, unknown>).client_name ??
        (job as Record<string, unknown>).client ??
        (job as Record<string, unknown>).msp_name ??
        (job as Record<string, unknown>).facility ??
        ""
      ).trim();
      if (c && c !== "—" && c !== "-") set.add(c);
    }
    for (const row of rows) {
      const job = one(row.job_requisitions);
      const c = String(
        job.facility_name ??
        job.client_name ??
        job.client ??
        job.msp_name ??
        job.facility ??
        ""
      ).trim();
      if (c && c !== "—" && c !== "-") set.add(c);
    }
    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b));
    return ["All", ...sorted];
  }, [isSmb, jobOptions, rows]);

  const dynamicOwnerOptions = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      const name = row.assignedRecruiter?.name?.trim();
      if (name) set.add(name);
    }
    for (const member of assignRecruiterMembers) {
      const name = member.name?.trim();
      if (name) set.add(name);
    }
    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b));
    return ["All", "Me", "Unassigned", ...sorted];
  }, [rows, assignRecruiterMembers]);

  const editFiltersValue = useMemo(
    (): ApplicationsExtendedFilterValues => ({
      status: listingStatusFilter,
      stage: listingStageFilter,
      location: locationFilter,
      evaluation: evaluationFilter,
      workflow: workflowFilter,
      matchScore: matchScoreFilter,
      dateApplied: dateAppliedFilter,
      job: listingJobFilter,
      skills: skillsFilter,
      matchStatus: matchFilter === "All" ? "" : matchFilter,
      client: clientFilter === "All" ? "" : clientFilter,
      assignee:
        ownerFilter === "All" || ownerFilter === "All Recruiters" ? "" : ownerFilter,
    }),
    [
      listingStatusFilter,
      listingStageFilter,
      locationFilter,
      evaluationFilter,
      workflowFilter,
      matchScoreFilter,
      dateAppliedFilter,
      listingJobFilter,
      skillsFilter,
      matchFilter,
      clientFilter,
      ownerFilter,
    ]
  );

  const handleSaveEditFilters = useCallback((next: ApplicationsExtendedFilterValues) => {
    setListingStatusFilter(next.status);
    setListingStageFilter(next.stage);
    setLocationFilter(next.location);
    setEvaluationFilter(next.evaluation);
    setWorkflowFilter(next.workflow);
    setMatchScoreFilter(next.matchScore);
    setDateAppliedFilter(next.dateApplied);
    setListingJobFilter(next.job);
    setSkillsFilter(next.skills);
    setMatchFilter(next.matchStatus || "");
    setClientFilter(next.client || "");
    setOwnerFilter(next.assignee || "");
  }, [setClientFilter, setDateAppliedFilter, setEvaluationFilter, setListingJobFilter, setListingStageFilter, setListingStatusFilter, setLocationFilter, setMatchFilter, setMatchScoreFilter, setOwnerFilter, setSkillsFilter, setWorkflowFilter]);

  const activeFilterCount = useMemo(() => {
    return [
      listingStatusFilter,
      listingStageFilter,
      locationFilter,
      evaluationFilter,
      workflowFilter,
      matchScoreFilter,
      dateAppliedFilter,
      listingJobFilter,
      matchFilter && matchFilter !== "All" ? matchFilter : "",
      clientFilter && clientFilter !== "All" ? clientFilter : "",
      ownerFilter && ownerFilter !== "All" && ownerFilter !== "All Recruiters"
        ? ownerFilter
        : "",
    ].filter(Boolean).length;
  }, [
    listingStatusFilter,
    listingStageFilter,
    locationFilter,
    evaluationFilter,
    workflowFilter,
    matchScoreFilter,
    dateAppliedFilter,
    listingJobFilter,
    matchFilter,
    clientFilter,
    ownerFilter,
  ]);

  const handleApplyApplicationsSearch = useCallback(
    (next: { query: string; skills: string[] }) => {
      setCandidateSearchQuery(next.query);
      setSkillsFilter(next.skills);
      setPage(1);
    },
    [setCandidateSearchQuery, setPage, setSkillsFilter]
  );

  const handleResetApplicationsSearch = useCallback(() => {
    handleSaveEditFilters({ ...EMPTY_APPLICATIONS_EXTENDED_FILTERS });
    setCandidateSearchQuery("");
    setDebouncedCandidateSearchQuery("");
    setKeywordQuery("");
    setRoleFilter("");
    setHighlightMultiJobApplicants(false);
    setActiveTab("all");
    setListSort(EMPTY_APPLICATION_LIST_SORT);
    setPage(1);
    setSelectedIds(new Set());
    // Clear job filter as well
    if (jobId) {
      selectAllJobs();
    } else {
      setLoading(true);
      setApplicationsRefreshNonce((value) => value + 1);
    }
  }, [handleSaveEditFilters, jobId, selectAllJobs, setActiveTab, setCandidateSearchQuery, setDebouncedCandidateSearchQuery, setHighlightMultiJobApplicants, setKeywordQuery, setListSort, setLoading, setPage, setRoleFilter]);

  const handleResetApplicantKeywordSearch = useCallback(() => {
    setCandidateSearchQuery("");
    setDebouncedCandidateSearchQuery("");
    setKeywordQuery("");
    setPage(1);
    setSelectedIds(new Set());
  }, [setCandidateSearchQuery, setDebouncedCandidateSearchQuery, setKeywordQuery, setPage]);

  /** Search button flushes debounce so pagination/total use the typed query immediately. */
  const handleCommitApplicantSearch = useCallback(() => {
    const nextApplicant = candidateSearchQuery.trim();
    const nextKeyword = keywordQuery.trim();
    setCandidateSearchQuery(nextApplicant);
    setDebouncedCandidateSearchQuery(nextApplicant);
    setKeywordQuery(nextKeyword);
    setPage(1);
    setSelectedIds(new Set());
  }, [candidateSearchQuery, keywordQuery, setCandidateSearchQuery, setDebouncedCandidateSearchQuery, setKeywordQuery, setPage]);

  const statusTabs = useMemo(() => {
    const pipeline = jobScopedStatusOptions.filter((option) => option.systemKey !== "archived");
    const archivedTab = statusOptions.find((option) => option.systemKey === "archived");
    const visible = archivedTab
      ? [...pipeline.filter((option) => option.id !== archivedTab.id), archivedTab]
      : pipeline;
    return [
      { id: "all" as const, label: "All", sortOrder: -1, groupId: null, groupName: null, groupDescription: null, groupSortOrder: null, groupSystemKey: null },
      ...visible.map((option) => ({
        id: option.id,
        label: option.name,
        sortOrder: option.sortOrder,
        groupId: option.groupId ?? null,
        groupName: option.groupName ?? null,
        groupDescription: option.groupDescription ?? null,
        groupSortOrder: option.groupSortOrder ?? null,
        groupSystemKey: option.groupSystemKey ?? null,
      })),
    ];
  }, [jobScopedStatusOptions, statusOptions]);

  const pipelineTabSections = useMemo(() => {
    const rest = statusTabs.filter((tab) => tab.id !== "all");
    return groupStatuses(
      rest.map((tab) => ({
        ...tab,
        id: tab.id,
        name: tab.label,
      }))
    );
  }, [statusTabs]);


  /** When ?tab=closed, jump to the concrete status tab that owns the closed candidates. */
  useEffect(() => {
    if (resolvedActiveTab !== "closed") return;
    if (!listMeta.buckets.length || !statusOptions.length) return;
    const bestId = bestPipelineStatusId(listMeta.buckets, "closed");
    if (!bestId) return;

    setActiveTab(bestId);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", bestId);
    router.replace(`${pathname}?${params.toString()}`);
  }, [resolvedActiveTab, listMeta.buckets, statusOptions, searchParams, router, pathname, setActiveTab]);

  /**
   * In Process links arrive as ?tab=in_process or a pipeline key such as reviewing.
   * Those keys match the first catalog status, which can be empty. Open the
   * in-process status that actually has this job's applicants.
   */
  useEffect(() => {
    const rawTab = searchParams.get("tab")?.trim() || "";
    const pipelineRedirect = new Set([
      "in_process",
      "in-process",
      "reviewing",
      "shortlisted",
      "interviewing",
    ]);
    if (!pipelineRedirect.has(rawTab)) return;
    if (!listMeta.buckets.length || !statusOptions.length) return;
    const bestId = bestPipelineStatusId(listMeta.buckets, "in_process");
    if (!bestId || bestId === rawTab) return;

    setActiveTab(bestId);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", bestId);
    router.replace(`${pathname}?${params.toString()}`);
  }, [listMeta.buckets, statusOptions, searchParams, router, pathname, setActiveTab]);

  useLayoutEffect(() => {
    const scroller = statusTabsScrollRef.current;
    const tabButton = activeStatusTabRef.current;
    if (!scroller || !tabButton) return;

    const scrollTabIntoView = () => {
      const scrollerRect = scroller.getBoundingClientRect();
      const tabRect = tabButton.getBoundingClientRect();
      const tabCenter = tabRect.left + tabRect.width / 2;
      const scrollerCenter = scrollerRect.left + scrollerRect.width / 2;
      const nextLeft = scroller.scrollLeft + (tabCenter - scrollerCenter);
      const maxLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      scroller.scrollTo({
        left: Math.max(0, Math.min(maxLeft, nextLeft)),
        behavior: "smooth",
      });
    };

    scrollTabIntoView();
    const frame = window.requestAnimationFrame(scrollTabIntoView);
    const timer = window.setTimeout(scrollTabIntoView, 120);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [resolvedActiveTab, statusTabs]);

  const selectableStatusOptions = useMemo(
    () => statusOptions.filter((option) => option.systemKey !== "archived"),
    [statusOptions]
  );

  const tabCounts = useMemo(() => {
    if (listMeta.paged) {
      const fromBuckets = tabCountsFromBuckets(listMeta.buckets, statusOptions);
      return {
        ...fromBuckets,
        // Keep All badge aligned with unique-applicant pagination total.
        all: listMeta.total,
        [ANALYZED_APPLICANTS_TAB]: listMeta.analyzedCount,
      };
    }
    const counts: Record<string, number> = { all: 0, [ANALYZED_APPLICANTS_TAB]: 0 };
    for (const option of statusOptions) counts[option.id] = 0;
    for (const row of rows) {
      counts.all += 1;
      if (isAnalyzedJobApplication(row)) counts[ANALYZED_APPLICANTS_TAB] += 1;

      const archived = isRowArchived(row, statusOptions);
      const statusId = rowStatusId(row);
      if (statusId && statusId in counts) {
        counts[statusId] += 1;
        continue;
      }
      const byKey = statusOptions.find(
        (option) =>
          option.systemKey &&
          option.systemKey ===
            (archived ? "archived" : normalizeApplicationStatus(row.status))
      );
      if (byKey) counts[byKey.id] += 1;
    }
    return counts;
  }, [rows, statusOptions, listMeta.paged, listMeta.buckets, listMeta.analyzedCount, listMeta.total]);

  // Keyword/applicant search are server-paged via `q`. Only keep filters that still
  // narrow the current page in the browser so we don't trust listMeta.total blindly.
  const hasClientFilters = Boolean(
    (roleFilter &&
      roleFilter !== "All" &&
      roleFilter !== "All jobs" &&
      roleFilter !== "All Jobs" &&
      roleFilter !== "All Roles" &&
      roleFilter !== "All IT") ||
    (clientFilter && clientFilter !== "All") ||
    (matchFilter && matchFilter !== "All") ||
    (ownerFilter && ownerFilter !== "All" && ownerFilter !== "All Recruiters")
  );

  const baseFilteredRows = useMemo(() => {
    let next = rows;
    if (!listMeta.paged) {
      next = next.filter((row) => matchesTab(row, resolvedActiveTab, statusOptions));
      if (locationFilter) {
        next = next.filter((row) => {
          const loc = applicantLocation(row);
          return loc.toLowerCase().includes(locationFilter.toLowerCase());
        });
      }
      const query = candidateSearchQuery.trim();
      if (query) {
        next = next.filter((row) => matchesApplicationListSearch(row, query));
      }
      if (listingStatusFilter) {
        next = next.filter((row) => rowStatusId(row) === listingStatusFilter);
      }
      if (listingJobFilter) {
        next = next.filter((row) => row.job_requisition_id === listingJobFilter);
      }
      if (listingStageFilter) {
        next = next.filter(
          (row) => rowStageName(row, statusOptions, stageLanes) === listingStageFilter
        );
      }
      if (evaluationFilter === "analyzed") {
        next = next.filter((row) => row.ai_match_status === "ANALYZED");
      } else if (evaluationFilter === "not_yet") {
        next = next.filter((row) => row.ai_match_status !== "ANALYZED");
      }
      if (workflowFilter) {
        next = next.filter((row) => workflowName(row) === workflowFilter);
      }
      if (matchScoreFilter) {
        next = next.filter((row) =>
          applicationMatchesMatchScoreFilter(row.ai_match_score, matchScoreFilter)
        );
      }
      if (dateAppliedFilter) {
        next = next.filter((row) =>
          applicationMatchesDateAppliedFilter(row.submitted_at || row.created_at, dateAppliedFilter)
        );
      }
    }

    // Role filter (job title — options come from all created jobs)
    if (
      roleFilter &&
      roleFilter !== "All" &&
      roleFilter !== "All jobs" &&
      roleFilter !== "All Jobs" &&
      roleFilter !== "All Roles" &&
      roleFilter !== "All IT"
    ) {
      const normRole = roleFilter.toLowerCase().trim();
      next = next.filter((row) => {
        const r = (row.job_role || String(one(row.job_requisitions).public_title ?? "")).toLowerCase().trim();
        return r === normRole || r.includes(normRole) || normRole.includes(r);
      });
    }

    // Client filter (SMB: Department filter, FSD A2)
    if (clientFilter && clientFilter !== "All") {
      const normClient = clientFilter.toLowerCase().trim();
      next = next.filter((row) => {
        const job = one(row.job_requisitions);
        if (isSmb) return String(job.department ?? "").toLowerCase().trim() === normClient;
        const c = String(
          job.facility_name ??
          job.client_name ??
          job.client ??
          job.msp_name ??
          job.facility ??
          job.location ??
          ""
        ).toLowerCase().trim();
        return c === normClient || c.includes(normClient);
      });
    }

    // Match band filter
    if (matchFilter && matchFilter !== "All") {
      const normMatch = matchFilter.toLowerCase().trim();
      next = next.filter((row) => {
        const analyzed =
          row.ai_match_status === "ANALYZED" ||
          row.ai_match_score != null ||
          Boolean(row.ai_match_category) ||
          Boolean(row.ai_match_display_category);
        const band = listingDisplayFitBand({
          analyzed,
          stage: row.ai_match_stage,
          category: row.ai_match_category,
          displayCategory: row.ai_match_display_category,
          score: row.ai_match_score,
          counts: row.ai_requirement_counts,
        });
        if (normMatch.includes("strong")) {
          return band === "strong" || (row.ai_match_score != null && row.ai_match_score >= 70);
        }
        if (normMatch.includes("review")) {
          return band === "review" || (row.ai_match_score != null && row.ai_match_score >= 40 && row.ai_match_score < 70);
        }
        if (normMatch.includes("not match") || normMatch.includes("low")) {
          return band === "low" || (row.ai_match_score != null && row.ai_match_score < 40);
        }
        return true;
      });
    }

    // Owner filter
    if (ownerFilter && ownerFilter !== "All" && ownerFilter !== "All Recruiters") {
      if (ownerFilter === "Unassigned") {
        next = next.filter((row) => !row.assigned_recruiter_user_id);
      } else if (ownerFilter === "Me") {
        next = next.filter((row) => Boolean(row.assigned_recruiter_user_id));
      } else {
        const normOwner = ownerFilter.toLowerCase().trim();
        next = next.filter((row) => {
          const name = String(row.assignedRecruiter?.name ?? "").toLowerCase().trim();
          return name.includes(normOwner);
        });
      }
    }

    // Keywords are sent as `q` on the paged API; only re-filter locally on unpaged loads.
    if (!listMeta.paged && keywordQuery.trim()) {
      const kw = keywordQuery.toLowerCase().trim();
      next = next.filter((row) => matchesApplicationListSearch(row, kw));
    }

    return sortApplicationRows(next, listSort);
  }, [rows, resolvedActiveTab, locationFilter, listSort, candidateSearchQuery, keywordQuery, roleFilter, clientFilter, matchFilter, ownerFilter, statusOptions, listingStatusFilter, listingJobFilter, listingStageFilter, evaluationFilter, workflowFilter, matchScoreFilter, dateAppliedFilter, listMeta.paged, isSmb]);

  const multiJobApplicantCount = useMemo(() => {
    if (listMeta.paged && !hasClientFilters) return listMeta.multiJobApplicantCount;
    return countUniqueMultiJobApplicants(
      baseFilteredRows,
      (row) => Number(row.appliedJobCount ?? 1),
      (row) => applicantGroupKey(row)
    );
  }, [baseFilteredRows, listMeta.paged, hasClientFilters, listMeta.multiJobApplicantCount]);

  const filteredRows = useMemo(() => {
    if (!highlightMultiJobApplicants) return baseFilteredRows;
    return baseFilteredRows.filter((row) => Number(row.appliedJobCount ?? 1) > 1);
  }, [baseFilteredRows, highlightMultiJobApplicants]);

  // Group before paging on client-filtered paths so page size counts unique applicants.
  // Server-paged paths already return one row per email/worker from staff_application_list_page.
  const uniqueFilteredRows = useMemo(
    () => groupApplicantRows(filteredRows),
    [filteredRows]
  );
  const archivedStatusOption = useMemo(
    () => statusOptions.find((option) => option.systemKey === "archived") ?? null,
    [statusOptions]
  );
  const viewingArchivedApplicants = Boolean(
    archivedStatusOption && resolvedActiveTab === archivedStatusOption.id
  );
  const archivedApplicantsCount = archivedStatusOption
    ? Number(tabCounts[archivedStatusOption.id] ?? 0)
    : null;

  // BUG-198: All tab must not include archived (server should exclude them; keep a client guard).
  const pagedActiveRows = useMemo(() => {
    const grouped = groupApplicantRows(rows);
    if (resolvedActiveTab === "all") {
      return grouped.filter((row) => !isRowArchived(row, statusOptions));
    }
    return grouped;
  }, [rows, resolvedActiveTab, statusOptions]);

  // Prefer the unique-applicant RPC total. If the loaded page is empty after a search
  // or filter, never keep a stale unfiltered total (avoids "1-0 of 344").
  const resultTotal = (() => {
    if (listMeta.paged && !hasClientFilters) {
      if (!loading && rows.length === 0) return 0;
      return Math.max(0, Number(listMeta.total) || 0);
    }
    return uniqueFilteredRows.length;
  })();
  const totalPages = Math.max(1, Math.ceil(resultTotal / pageSize));
  const currentPage = Math.min(page, totalPages);
  useEffect(() => {
    if (!loading && page > totalPages) setPage(totalPages);
  }, [loading, page, totalPages, setPage]);
  const displayRows = useMemo(() => {
    if (listMeta.paged && !hasClientFilters) {
      return pagedActiveRows;
    }
    return uniqueFilteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  }, [
    listMeta.paged,
    hasClientFilters,
    pagedActiveRows,
    uniqueFilteredRows,
    currentPage,
    pageSize,
  ]);
  const pageStart =
    resultTotal === 0 || displayRows.length === 0
      ? 0
      : (currentPage - 1) * pageSize + 1;
  const pageEnd =
    resultTotal === 0 || displayRows.length === 0
      ? 0
      : Math.min(resultTotal, pageStart + displayRows.length - 1);

  const displayTotal = resultTotal;
  // Keep a flat id list for selection helpers that still expect ApplicationRow[].
  const paginatedRows = displayRows;

  /** Opens the Applicant Overview review workspace, scoped to the active job filter. */
  const applicantOverviewHref = useMemo(() => {
    const scopedJobId = jobId || listingJobFilter;
    const isValidApplicationRow = (
      row: ApplicationRow | undefined
    ): row is ApplicationRow => Boolean(row?.id && row?.job_requisition_id);
    const singleSelectedRow =
      selectedIds.size === 1
        ? displayRows.find((row) => selectedIds.has(row.id) && isValidApplicationRow(row)) ??
          rows.find((row) => selectedIds.has(row.id) && isValidApplicationRow(row))
        : undefined;
    const targetRow =
      singleSelectedRow ??
      (scopedJobId
        ? displayRows.find(
            (row) => row.job_requisition_id === scopedJobId && isValidApplicationRow(row)
          )
        : undefined) ??
      displayRows.find(isValidApplicationRow);
    const params = new URLSearchParams();
    if (targetRow) {
      params.set("applicationId", targetRow.id);
    }
    params.set("jobId", scopedJobId || "all");
    return `/admin_recruiter/applications/review?${params.toString()}`;
  }, [jobId, listingJobFilter, selectedIds, displayRows, rows]);

  const rawListColumns = ensureActionsLast(
    listColumnOrder.length ? listColumnOrder : DEFAULT_APPLICATION_COLUMNS
  );
  const listColumns = isSmb
    ? rawListColumns.filter((id) => id !== "clientName")
    : rawListColumns;
  // Selection is for export / archive / delete / analyze — not claim-gated.
  const allVisibleSelected =
    displayRows.length > 0 && displayRows.every((row) => selectedIds.has(row.id));

  const someVisibleSelected = displayRows.some((row) => selectedIds.has(row.id));

  const selectedOnPageCount = displayRows.filter((row) => selectedIds.has(row.id)).length;

  const selectedEligibleCount = useMemo(
    () =>
      [...selectedIds].filter((id) => {
        const row = rows.find((item) => item.id === id);
        if (!row) return false;
        return isApplicationClaimEligible({
          assignedRecruiterUserId: row.assigned_recruiter_user_id,
          status: row.status,
          currentUserId: currentUserId ?? "",
        }).eligible;
      }).length,
    [selectedIds, rows, currentUserId]
  );

  const { analyzeIds: jobAnalyzeIds } = useMemo(
    () =>
      partitionMatchAnalysisTargets(
        rows.map((row) => ({ applicationId: row.id, status: row.ai_match_status }))
      ),
    [rows]
  );
  const analyzeAllCount = listMeta.paged ? listMeta.scopeUnanalyzedCount : jobAnalyzeIds.length;

  const { analyzeIds: selectedAnalyzeIds, reanalyzeIds: selectedReanalyzeIds } = useMemo(
    () =>
      partitionMatchAnalysisTargets(
        [...selectedIds].map((id) => {
          const row = rows.find((r) => r.id === id);
          return { applicationId: id, status: row?.ai_match_status };
        })
      ),
    [selectedIds, rows]
  );
  const bulkAnalyzeBusy = bulkAnalyzingIds.size > 0;

  const exportFilenameBase = jobId ? `job-candidates-${jobId.slice(0, 8)}` : "job-candidates";

  async function rowsForExport() {
    if (selectedIds.size > 0) {
      const selected = rows.filter((row) => selectedIds.has(row.id));
      const base = selected.length > 0 ? selected : rows;
      return base.map((row) => ({
        ...row,
        statusName: rowStatusName(row, statusOptions),
      }));
    }

    const params = new URLSearchParams();
    params.set("page", "1");
    params.set("export", "1");
    params.set("tzOffset", String(new Date().getTimezoneOffset()));
    params.set("sort", listSort.column ?? "evaluation");
    params.set("sortDir", listSort.direction);
    if (jobId) params.set("jobId", jobId);
    if (matchScoreFilter) params.set("matchScore", matchScoreFilter);
    if (skillsFilter.length) params.set("skills", skillsFilter.join(","));
    const tab = resolveApplicationTabParam(String(activeTab), statusOptions);
    if (tab !== "all") params.set("tab", tab);
    if (debouncedCandidateSearchQuery.trim()) params.set("q", debouncedCandidateSearchQuery.trim());
    if (locationFilter) params.set("location", locationFilter);
    if (listingStatusFilter) params.set("statusId", listingStatusFilter);
    if (listingJobFilter) params.set("listingJobId", listingJobFilter);
    if (listingStageFilter) params.set("stage", listingStageFilter);
    if (evaluationFilter) params.set("evaluation", evaluationFilter);
    if (workflowFilter) params.set("workflow", workflowFilter);
    if (dateAppliedFilter) params.set("dateApplied", dateAppliedFilter);
    if (highlightMultiJobApplicants) params.set("multiJob", "1");
    const response = await screenFetch(`/api/admin/job-applications?${params}`, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Failed to export applications");
    const applications = (payload.applications ?? []) as ApplicationRow[];
    return applications.map((row) => ({
      ...row,
      statusName: row.statusName || rowStatusName(row, statusOptions),
    }));
  }

  async function handleExportApplicationsCsv() {
    exportApplicationsCsv(await rowsForExport(), {
      includeJob: !jobId,
      filename: `${exportFilenameBase}.csv`,
    });
  }

  async function handleExportApplicationsXls() {
    exportApplicationsXls(await rowsForExport(), {
      includeJob: !jobId,
      filename: `${exportFilenameBase}.xls`,
    });
  }

  const locationOptions = useMemo(() => {
    if (listMeta.paged) return listMeta.locations;
    const set = new Set<string>();
    for (const row of rows) {
      const loc = applicantLocation(row);
      if (loc) set.add(loc);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rows, listMeta.paged, listMeta.locations]);

  function toggleSelectAllVisible() {
    setSelectedIds((current) => {
      const next = new Set(current);
      const pageIds = (displayRows.length > 0 ? displayRows : paginatedRows).map((row) => row.id);
      const allSelected =
        pageIds.length > 0 && pageIds.every((id) => next.has(id));
      if (allSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  function toggleSelect(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function resetDeleteScopeState() {
    setDeleteJobChoices([]);
    setDeleteSelectedApplicationId("");
    setDeleteAllForCandidate(false);
    setDeleteScopeLoading(false);
    setDeleteCandidateLabel("");
  }

  async function loadApplicationsForDeleteScope(row: ApplicationRow): Promise<ApplicationRow[]> {
    const local = row.groupedApplications?.length ? row.groupedApplications : [row];
    const expected = Math.max(Number(row.appliedJobCount ?? 1) || 1, local.length);
    if (local.length >= expected && expected > 1) {
      return [...local].sort((a, b) => {
        const aTime = new Date(a.submitted_at || a.created_at).getTime();
        const bTime = new Date(b.submitted_at || b.created_at).getTime();
        return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
      });
    }

    const email = applicantEmail(row).trim().toLowerCase();
    const workerId = resolveApplicationWorkerId(row) || row.worker_id?.trim() || "";
    if (!workerId && !email) return local;

    try {
      const params = new URLSearchParams();
      if (workerId) {
        params.set("workerId", workerId);
      } else {
        params.set("page", "1");
        params.set("pageSize", "50");
        params.set("q", email);
      }
      const response = await screenFetch(`/api/admin/job-applications?${params}`, { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Failed to load applications");
      let applications = (payload.applications ?? []) as ApplicationRow[];
      if (!workerId && email) {
        applications = applications.filter(
          (item) => applicantEmail(item).trim().toLowerCase() === email
        );
      }
      if (!applications.length) applications = local;
      if (workerId && local.length) {
        const byId = new Map(applications.map((item) => [item.id, item]));
        for (const item of local) {
          if (!byId.has(item.id)) byId.set(item.id, item);
        }
        applications = Array.from(byId.values());
      }
      return [...applications].sort((a, b) => {
        const aTime = new Date(a.submitted_at || a.created_at).getTime();
        const bTime = new Date(b.submitted_at || b.created_at).getTime();
        return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
      });
    } catch {
      return local;
    }
  }

  async function prepareDeleteConfirm(seedIds: string[]) {
    const uniqueSeedIds = [...new Set(seedIds.map(String).filter(Boolean))];
    setPendingDeleteIds(uniqueSeedIds);
    setDeleteError(null);
    resetDeleteScopeState();
    setDeleteConfirmOpen(true);

    if (uniqueSeedIds.length !== 1) return;

    const seedRow = findApplicationRow(uniqueSeedIds[0]!);
    if (!seedRow) return;

    const maybeMulti = Number(seedRow.appliedJobCount ?? 1) > 1 || (seedRow.groupedApplications?.length ?? 0) > 1;
    if (!maybeMulti) {
      setDeleteCandidateLabel(applicantName(seedRow));
      setDeleteJobChoices([
        { applicationId: seedRow.id, jobTitle: applicationJobTitle(seedRow) },
      ]);
      setDeleteSelectedApplicationId(seedRow.id);
      return;
    }

    setDeleteCandidateLabel(applicantName(seedRow));
    setDeleteScopeLoading(true);
    try {
      const applications = await loadApplicationsForDeleteScope(seedRow);
      // Keep the currently selected/listed application first, then remaining jobs.
      const ordered = [
        ...applications.filter((item) => item.id === seedRow.id),
        ...applications.filter((item) => item.id !== seedRow.id),
      ];
      const choices = (ordered.length ? ordered : applications).map((item) => ({
        applicationId: item.id,
        jobTitle: applicationJobTitle(item),
      }));
      setDeleteJobChoices(choices);
      setDeleteSelectedApplicationId(choices[0]?.applicationId ?? seedRow.id);
      setDeleteAllForCandidate(false);
    } finally {
      setDeleteScopeLoading(false);
    }
  }

  async function handleConfirmDeleteCandidates() {
    let idsToDelete =
      pendingDeleteIds.length > 0 ? pendingDeleteIds : [...selectedIds];

    if (deleteJobChoices.length > 1) {
      idsToDelete = deleteAllForCandidate
        ? deleteJobChoices.map((choice) => choice.applicationId)
        : deleteSelectedApplicationId
          ? [deleteSelectedApplicationId]
          : idsToDelete.slice(0, 1);
    }

    if (deleteBusy || deleteScopeLoading || idsToDelete.length === 0) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const response = await screenFetch("/api/admin/job-applications", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: idsToDelete }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof payload.error === "string" ? payload.error : "Failed to delete candidates"
        );
      }
      const deletedIds = new Set<string>(
        Array.isArray(payload.deletedIds) ? payload.deletedIds.map(String) : []
      );
      const deletedCount =
        typeof payload.count === "number" ? payload.count : deletedIds.size;
      // Keep table + footer in sync immediately; refresh refills up to pageSize.
      setRows((current) => current.filter((row) => !deletedIds.has(row.id)));
      setListMeta((current) => ({
        ...current,
        total: Math.max(0, Number(current.total) - deletedCount),
      }));
      // Clear search so the list does not stay on an empty "No data found" filter.
      setCandidateSearchQuery("");
      setDebouncedCandidateSearchQuery("");
      setKeywordQuery("");
      setLoading(true);
      setMetricsLoading(true);
      setPage(1);
      setApplicationsRefreshNonce((current) => current + 1);
      const multiJobDelete = deleteJobChoices.length > 1;
      const deletedAllApps = deleteAllForCandidate;
      const candidateLabel = deleteCandidateLabel;
      setSelectedIds(new Set());
      setPendingDeleteIds([]);
      resetDeleteScopeState();
      setDeleteConfirmOpen(false);
      toast.success(
        multiJobDelete
          ? deletedAllApps
            ? `Deleted all ${deletedCount} applications${candidateLabel ? ` for ${candidateLabel}` : ""}`
            : `Deleted 1 application${candidateLabel ? ` for ${candidateLabel}` : ""}`
          : `Deleted ${deletedCount} candidate${deletedCount === 1 ? "" : "s"}`,
        { duration: ACTION_TOAST_DURATION_MS }
      );
    } catch (deleteErr) {
      const message =
        deleteErr instanceof Error ? deleteErr.message : "Failed to delete candidates";
      setDeleteError(message);
      toast.error(message);
    } finally {
      setDeleteBusy(false);
    }
  }

  function findApplicationRow(applicationId: string): ApplicationRow | undefined {
    const fromList = rows.find((item) => item.id === applicationId);
    if (fromList) return fromList;
    const fromGrouped = rows
      .flatMap((item) => item.groupedApplications ?? [])
      .find((item) => item.id === applicationId);
    if (fromGrouped) return fromGrouped;
    return jobsPopover?.applications.find((item) => item.id === applicationId);
  }

  function actionRow(): ApplicationRow | null {
    if (!actionTargetRowId) return null;
    return findApplicationRow(actionTargetRowId) ?? null;
  }

  function beginDeleteCandidate(applicationId: string) {
    void prepareDeleteConfirm([applicationId]);
  }

  function beginBulkArchiveSelected() {
    const ids = [...selectedIds].filter((id) => {
      const row = rows.find((item) => item.id === id);
      return row && !isRowArchived(row, statusOptions);
    });
    if (archiveBusy || ids.length === 0) {
      toast.success("No candidates needed archiving");
      return;
    }
    const archivedOption = statusOptions.find((option) => option.systemKey === "archived");
    if (!archivedOption) {
      toast.error("Archived status is not configured for this organization.");
      return;
    }
    setPendingArchiveIds(ids);
    setPendingArchiveLabel(
      ids.length === 1
        ? applicantName(findApplicationRow(ids[0]!) ?? ({} as ApplicationRow)).trim() || "this candidate"
        : `${ids.length} candidates`
    );
    setArchiveConfirmOpen(true);
  }

  async function handleBulkArchiveSelected(ids: string[]) {
    if (archiveBusy || ids.length === 0) return;
    const archivedOption = statusOptions.find((option) => option.systemKey === "archived");
    if (!archivedOption) {
      toast.error("Archived status is not configured for this organization.");
      return;
    }
    setArchiveBusy(true);
    const archivedIds: string[] = [];
    try {
      for (const id of ids) {
        const row = findApplicationRow(id);
        if (!row || isRowArchived(row, statusOptions)) continue;
        const ok = await applyApplicationStatus(
          id,
          archivedOption,
          "Archived from candidates list",
          { switchToArchivedTab: false, quiet: true, skipListRefresh: true }
        );
        if (ok) archivedIds.push(id);
      }
      if (archivedIds.length > 0) {
        const archivedSet = new Set(archivedIds);
        // Drop archived people from the current page immediately (same pattern as delete).
        // Bucket/total counts were already adjusted inside applyApplicationStatus.
        setRows((current) => current.filter((row) => !archivedSet.has(row.id)));
        setSelectedIds(new Set());
        setLoading(true);
        setApplicationsRefreshNonce((value) => value + 1);
        toast.success(
          `Archived ${archivedIds.length} candidate${archivedIds.length === 1 ? "" : "s"}`,
          { duration: ACTION_TOAST_DURATION_MS }
        );
      } else {
        toast.success("No candidates needed archiving");
        setSelectedIds(new Set());
      }
    } finally {
      setArchiveBusy(false);
      setArchiveConfirmOpen(false);
      setPendingArchiveIds([]);
    }
  }

  function beginUpdateResume(applicationId: string) {
    const row = findApplicationRow(applicationId);
    if (!row) return;
    const workerId = resolveApplicationWorkerId(row);
    const profile = Array.isArray(row.applicant_profiles)
      ? row.applicant_profiles[0]
      : row.applicant_profiles;
    const profileId =
      profile && typeof profile === "object" && typeof (profile as { id?: unknown }).id === "string"
        ? String((profile as { id: string }).id).trim()
        : "";
    if (!workerId && !profileId) {
      setResumeErrorMessage("Candidate profile is not linked yet. Cannot update resume.");
      setResumeErrorOpen(true);
      return;
    }
    setUpdateResumeApplicationId(applicationId);
  }

  function handleResumeUpdated(
    applicationId: string,
    result: {
      resumeUploaded: boolean;
      firstName: string;
      lastName: string;
      autoQuickMatch?: {
        status: string;
        error: string | null;
        score: number | null;
        category: string | null;
        action: string | null;
        readiness: string | null;
        displayCategory?: string | null;
        stage?: string | null;
        requirementCounts?: ListingRequirementOutcomeCounts | null;
      } | null;
      parseStatus?: string | null;
      parseError?: string | null;
      previousResumeKept?: boolean;
      reused?: boolean;
    }
  ) {
    const match = result.resumeUploaded ? result.autoQuickMatch : null;
    const matchOk = match?.status === "ANALYZED";
    const matchPending = match?.status === "ANALYZING";
    const matchFailed = Boolean(result.resumeUploaded && match && !matchOk && !matchPending);

    setRows((current) =>
      current.map((row) => {
        if (row.id !== applicationId) return row;
        const profile = one(row.applicant_profiles);
        const worker = one(row.worker ?? null);
        const renamed = {
          ...row,
          applicant_profiles: {
            ...profile,
            first_name: result.firstName,
            last_name: result.lastName,
          },
          worker: { ...worker, first_name: result.firstName, last_name: result.lastName },
        } as ApplicationRow;

        if (!result.resumeUploaded) return renamed;
        if (matchOk && match) {
          return {
            ...renamed,
            ai_match_status: match.status,
            ai_match_score: match.score ?? null,
            ai_match_category: match.category ?? null,
            ai_match_action: match.action ?? null,
            ai_match_readiness: match.readiness ?? null,
            ai_match_display_category: match.displayCategory ?? null,
            ai_match_stage: match.stage ?? "quick",
            ai_requirement_counts: match.requirementCounts ?? null,
          };
        }
        if (matchPending) {
          return {
            ...renamed,
            ai_match_status: "ANALYZING",
            ai_match_score: null,
            ai_match_category: null,
            ai_match_action: null,
            ai_match_readiness: null,
            ai_match_display_category: null,
            ai_match_stage: null,
            ai_requirement_counts: null,
          };
        }
        return {
          ...renamed,
          ai_match_status: matchFailed ? "FAILED" : "READY",
          ai_match_score: null,
          ai_match_category: null,
          ai_match_action: null,
          ai_match_readiness: null,
          ai_match_display_category: null,
          ai_match_stage: null,
          ai_requirement_counts: null,
        };
      })
    );

    const candidateLabel =
      [result.firstName, result.lastName].filter(Boolean).join(" ").trim() || "Candidate";
    if (result.resumeUploaded) {
      toast.success(`${candidateLabel}: resume updated successfully`, {
        duration: ACTION_TOAST_DURATION_MS,
      });
      setResumeSuccessOpen(true);
      if (matchOk) {
        toast.success(`${candidateLabel}: Quick Match complete`, {
          duration: ACTION_TOAST_DURATION_MS,
        });
      } else if (matchPending) {
        toast.success(`${candidateLabel}: Quick Match is running in the background`, {
          duration: ACTION_TOAST_DURATION_MS,
        });
      } else if (result.previousResumeKept) {
        toast.error(
          result.parseError?.trim() ||
            "The new file was saved, but it could not be read. The previous resume is unchanged."
        );
      } else if (matchFailed) {
        toast.error(
          match?.error?.trim() ||
            "Quick Match did not finish — use Re-run Quick Match to try again."
        );
      }
    } else {
      toast.success(`${candidateLabel}: candidate details updated`, {
        duration: ACTION_TOAST_DURATION_MS,
      });
    }
  }

  function beginArchiveCandidate(applicationId: string) {
    const archivedOption = statusOptions.find((option) => option.systemKey === "archived");
    if (!archivedOption) {
      toast.error("Archived status is not configured for this organization.");
      return;
    }
    const row = findApplicationRow(applicationId);
    if (!row) return;
    if (isRowArchived(row, statusOptions)) {
      toast.success("Candidate is already archived");
      return;
    }
    const label = applicantName(row).trim() || "this candidate";
    setPendingArchiveIds([applicationId]);
    setPendingArchiveLabel(label);
    setArchiveConfirmOpen(true);
  }

  async function confirmPendingArchive() {
    const ids = pendingArchiveIds;
    if (ids.length === 0) {
      setArchiveConfirmOpen(false);
      return;
    }
    // One or many: same path so selection snackbar clears and the table refreshes.
    await handleBulkArchiveSelected(ids);
  }

  function openArchivedApplicantsView() {
    const archivedOption = statusOptions.find((option) => option.systemKey === "archived");
    if (!archivedOption) {
      toast.error("Archived status is not configured for this organization.");
      return;
    }
    if (resolvedActiveTab === archivedOption.id) {
      setActiveTab("all");
      const params = new URLSearchParams(searchParams.toString());
      params.delete("tab");
      router.replace(`${pathname}?${params.toString()}`);
      setPage(1);
      return;
    }
    setActiveTab(archivedOption.id);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", archivedOption.id);
    router.replace(`${pathname}?${params.toString()}`);
    setPage(1);
  }

  function beginUnarchiveCandidate(applicationId: string) {
    const newOption = statusOptions.find((option) => option.systemKey === "new");
    if (!newOption) {
      toast.error("New status is not configured for this organization.");
      return;
    }
    const row = findApplicationRow(applicationId);
    if (!row) return;
    if (!isRowArchived(row, statusOptions)) {
      toast.success("Candidate is not archived");
      return;
    }
    void applyApplicationStatus(applicationId, newOption, "Restored from archive");
  }

  async function applyApplicationStatus(
    applicationId: string,
    toOption: ApplicationStatusOption,
    note?: string,
    options?: { switchToArchivedTab?: boolean; quiet?: boolean; skipListRefresh?: boolean }
  ) {
    if (statusBusyIdRef.current) {
      if (!options?.quiet) {
        toast.error("Please wait — a status update is already in progress.");
      }
      return false;
    }
    const previousRow = findApplicationRow(applicationId);
    const wasArchived = previousRow ? isRowArchived(previousRow, statusOptions) : false;
    statusBusyIdRef.current = applicationId;
    setStatusBusyId(applicationId);
    try {
      const response = await screenFetch(
        `/api/admin/job-applications/${encodeURIComponent(applicationId)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            statusId: toOption.id,
            note: note?.trim() || undefined,
          }),
        }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof payload.error === "string" ? payload.error : "Failed to update status"
        );
      }
      const nextStatus = String(payload.application?.status ?? toOption.systemKey ?? "custom");
      const nextStatusId = String(payload.application?.statusId ?? toOption.id);
      const nextStatusName = String(payload.application?.statusName ?? toOption.name);
      const viewingArchivedTab =
        statusOptions.find((option) => option.id === resolvedActiveTab)?.systemKey === "archived" ||
        resolvedActiveTab === "archived";
      const previousStatusId = previousRow ? rowStatusId(previousRow) : null;
      const previousSystemKey =
        oneStatusJoin(previousRow?.application_statuses)?.system_key?.trim() ||
        statusOptions.find((option) => option.id === previousStatusId)?.systemKey ||
        null;

      setRows((current) => {
        // BUG-198: drop archived rows from All/active tabs immediately.
        if (toOption.systemKey === "archived" && !viewingArchivedTab) {
          return current.filter((row) => row.id !== applicationId);
        }
        if (wasArchived && toOption.systemKey !== "archived" && viewingArchivedTab) {
          return current.filter((row) => row.id !== applicationId);
        }
        return current.map((row) =>
          row.id === applicationId
            ? {
                ...row,
                status: nextStatus,
                status_id: nextStatusId,
                statusName: nextStatusName,
                statusNote: note?.trim() || payload.history?.note || null,
                application_statuses: {
                  id: nextStatusId,
                  name: nextStatusName,
                  system_key: toOption.systemKey,
                  color: toOption.color,
                },
              }
            : row
        );
      });

      // Keep Archived Applicants badge / status tab counts in sync before the refetch lands.
      if (!payload.unchanged) {
        setListMeta((current) => {
          const buckets = adjustApplicationListBucketsForStatusMove(current.buckets, {
            fromStatusId: previousStatusId,
            fromSystemKey: previousSystemKey,
            fromStatus: previousRow?.status ?? null,
            toStatusId: nextStatusId,
            toSystemKey: toOption.systemKey ?? null,
            toStatus: nextStatus,
            toStatusName: nextStatusName,
          });
          let total = current.total;
          if (toOption.systemKey === "archived" && !wasArchived) {
            total = Math.max(0, total - 1);
          } else if (wasArchived && toOption.systemKey !== "archived") {
            total = total + 1;
          }
          return { ...current, buckets, total };
        });
        if (!options?.skipListRefresh) {
          setApplicationsRefreshNonce((value) => value + 1);
        }
      }

      // Clear checkbox selection when this row was part of a bulk selection.
      setSelectedIds((current) => {
        if (!current.has(applicationId)) return current;
        const next = new Set(current);
        next.delete(applicationId);
        return next;
      });

      setPendingStatusChange(null);
      setStatusChangeNote("");
      if (!options?.quiet) {
        if (toOption.systemKey === "archived") {
          const candidateLabel = previousRow ? applicantName(previousRow) : "Candidate";
          toast.success(`${candidateLabel} archived successfully`, { duration: ACTION_TOAST_DURATION_MS });
          if (options?.switchToArchivedTab) {
            window.setTimeout(() => {
              setActiveTab(toOption.id);
              const params = new URLSearchParams(searchParams.toString());
              params.set("tab", toOption.id);
              router.replace(`${pathname}?${params.toString()}`);
            }, 300);
          }
        } else if (wasArchived && toOption.systemKey !== "archived") {
          const candidateLabel = previousRow ? applicantName(previousRow) : "Candidate";
          toast.success(`${candidateLabel} restored from archive`, { duration: ACTION_TOAST_DURATION_MS });
        } else if (payload.unchanged) {
          toast.success("Status unchanged");
        } else {
          const candidateLabel = previousRow ? applicantName(previousRow) : "Candidate";
          toast.success(
            statusChangeSuccessMessage(toOption.systemKey, nextStatusName, candidateLabel),
            { duration: ACTION_TOAST_DURATION_MS }
          );
        }
      } else if (options?.switchToArchivedTab && toOption.systemKey === "archived") {
        window.setTimeout(() => {
          setActiveTab(toOption.id);
          const params = new URLSearchParams(searchParams.toString());
          params.set("tab", toOption.id);
          router.replace(`${pathname}?${params.toString()}`);
        }, 300);
      }
      if (historyDialog?.applicationId === applicationId) {
        void loadStatusHistory(applicationId);
      }
      return true;
    } catch (updateError) {
      if (!options?.quiet) {
        toast.error(
          updateError instanceof Error ? updateError.message : "Failed to update status"
        );
      }
      return false;
    } finally {
      statusBusyIdRef.current = null;
      setStatusBusyId(null);
    }
  }

  async function handleScheduleInterview(payload: ScheduleInterviewPayload) {
    const row = actionRow();
    if (!row) return;
    setInterviewSubmitting(true);
    setInterviewError(null);
    try {
      const response = await screenFetch("/api/admin/applicant-appointments", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          applicationId: row.id,
          jobId: jobId || row.job_requisition_id,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        statusUpdated?: boolean;
        invitation?: {
          sentCount: number;
          failedCount: number;
          skippedCount: number;
          invitationStatus: "sent" | "partial" | "failed" | "pending";
        };
      };
      if (!response.ok) throw new Error(data.error || "Failed to schedule interview");
      if (data.statusUpdated) {
        setRows((current) =>
          current.map((item) =>
            item.id === row.id ? { ...item, status: "interviewing" } : item
          )
        );
      }
      setInterviewOpen(false);
      setInterviewError(null);
      setActionTargetRowId(null);
      const candidateLabel = applicantName(row);
      toast.success(`${candidateLabel}: ${invitationSuccessMessage(data.invitation)}`, {
        duration: ACTION_TOAST_DURATION_MS,
      });
    } catch (scheduleError) {
      const message =
        scheduleError instanceof Error ? scheduleError.message : "Failed to schedule interview";
      setInterviewError(message);
      toast.error(message);
    } finally {
      setInterviewSubmitting(false);
    }
  }

  function beginQuickStatusChange(
    applicationId: string,
    systemKey: ApplicationPipelineStatus,
    note?: string
  ) {
    const option = statusOptions.find((item) => item.systemKey === systemKey);
    if (!option) {
      toast.error("That status is not configured for this organization.");
      return;
    }
    const row = findApplicationRow(applicationId);
    if (!row) return;
    if (rowStatusId(row) === option.id) {
      toast.success(`Candidate is already ${option.name.toLowerCase()}`);
      return;
    }
    void applyApplicationStatus(applicationId, option, note);
  }

  function beginStatusChange(applicationId: string, toOption: ApplicationStatusOption) {
    const row = rows.find((item) => item.id === applicationId);
    if (!row) return;
    if (rowStatusId(row) === toOption.id) {
      setStatusMenu(null);
      return;
    }
    setStatusMenu(null);
    setRowActionsMenu(null);
    setPendingStatusChange({
      applicationId,
      fromLabel: rowStatusName(row, statusOptions),
      toOption,
    });
    setStatusChangeNote("");
  }

  function beginStatusChangeBySystemKey(
    applicationId: string,
    systemKey: ApplicationPipelineStatus
  ) {
    const option = statusOptions.find((item) => item.systemKey === systemKey);
    if (!option) {
      toast.error("That status is not configured for this organization.");
      return;
    }
    beginStatusChange(applicationId, option);
  }

  function beginApproveStatusChange(applicationId: string) {
    const option = resolveApproveStatusOption(statusOptions);
    if (!option) {
      toast.error("Approved status is not configured for this organization.");
      return;
    }
    beginStatusChange(applicationId, option);
  }

  async function confirmStatusChange() {
    if (!pendingStatusChange || statusBusyId) return;
    const { applicationId, toOption } = pendingStatusChange;
    await applyApplicationStatus(
      applicationId,
      toOption,
      statusChangeNote.trim() || undefined
    );
  }

  async function loadStatusHistory(applicationId: string) {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const response = await screenFetch(
        `/api/admin/job-applications/${encodeURIComponent(applicationId)}/status-history`,
        { cache: "no-store" }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof payload.error === "string" ? payload.error : "Failed to load status history"
        );
      }
      setHistoryEntries(payload.history ?? []);
    } catch (err) {
      setHistoryEntries([]);
      setHistoryError(err instanceof Error ? err.message : "Failed to load status history");
    } finally {
      setHistoryLoading(false);
    }
  }

  async function openStatusHistory(row: ApplicationRow) {
    setHistoryDialog({
      applicationId: row.id,
      candidateName: applicantName(row),
    });
    await loadStatusHistory(row.id);
  }

  function applyBulkMatchItem(row: ApplicationRow, item: BulkMatchAnalysisItem): ApplicationRow {
    const result = item.result ?? {};
    if (result.status === "FAILED") {
      return { ...row, ai_match_status: "FAILED" };
    }
    return {
      ...row,
      ai_match_status: result.status ?? row.ai_match_status,
      ai_match_score: result.score ?? row.ai_match_score,
      ai_match_category: result.category ?? row.ai_match_category,
      ai_match_action: result.action ?? row.ai_match_action,
      ai_match_readiness: result.readiness ?? row.ai_match_readiness,
      ai_match_display_category:
        result.analysis?.candidate_match?.display_category ?? row.ai_match_display_category,
      ai_match_stage: result.stage ?? result.ai_match_stage ?? row.ai_match_stage,
      ai_requirement_counts: result.requirementCounts ?? row.ai_requirement_counts,
      ai_analyzed_at:
        result.status === "ANALYZED"
          ? result.analyzedAt ?? new Date().toISOString()
          : row.ai_analyzed_at,
    };
  }

  async function runBulkMatchAnalyze(
    ids: string[],
    label: "Quick match" | "Re-quick match" = "Quick match",
    options?: { emptyMessage?: string }
  ) {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    if (!uniqueIds.length) {
      toast.error(
        options?.emptyMessage ??
          (label === "Re-quick match"
            ? "None of the selected applicants have a Quick Match yet"
            : "Selected applicants already have a Quick Match — use Re-quick match")
      );
      return;
    }
    if (bulkAnalyzeBusy || matchAnalyzingId) return;

    setBulkAnalyzingIds(new Set(uniqueIds));
    setRows((current) =>
      current.map((row) =>
        uniqueIds.includes(row.id) ? { ...row, ai_match_status: "ANALYZING" } : row
      )
    );

    try {
      const summary = await postBulkMatchAnalysis(
        uniqueIds,
        (chunk) => {
          const byId = new Map(chunk.map((item) => [item.jobApplicationId, item]));
          setRows((current) =>
            current.map((row) => {
              const item = byId.get(row.id);
              return item ? applyBulkMatchItem(row, item) : row;
            })
          );
        },
        { analysisProvider }
      );
      const outcome = describeBulkMatchAnalysisOutcome(summary);
      if (outcome.ok) {
        toast.success(outcome.message, { duration: ACTION_TOAST_DURATION_MS });
      } else {
        toast.error(outcome.message);
      }
    } catch (analyzeError) {
      setRows((current) =>
        current.map((row) =>
          uniqueIds.includes(row.id) && row.ai_match_status === "ANALYZING"
            ? { ...row, ai_match_status: "FAILED" }
            : row
        )
      );
      toast.error(
        analyzeError instanceof Error ? analyzeError.message : "Bulk match analysis failed"
      );
    } finally {
      setBulkAnalyzingIds(new Set());
    }
  }

  async function runMatchAnalyze(applicationId: string, mode: AnalysisMode = "analyze") {
    if (bulkAnalyzeBusy) return;
    setMatchAnalyzingId(applicationId);
    const candidateLabel = applicantName(
      findApplicationRow(applicationId) ?? ({ id: applicationId } as ApplicationRow)
    );
    try {
      const response = await screenFetch(
        `/api/admin/job-applications/${applicationId}/match-analysis`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ analysisMode: mode, analysisProvider }),
        }
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Match analysis failed");
      setRows((current) =>
        current.map((row) =>
          row.id === applicationId
            ? {
                ...row,
                ai_match_status: payload.status ?? row.ai_match_status,
                ai_match_score: payload.score ?? row.ai_match_score,
                ai_match_category: payload.category ?? row.ai_match_category,
                ai_match_action: payload.action ?? row.ai_match_action,
                ai_match_readiness: payload.readiness ?? row.ai_match_readiness,
                ai_match_display_category:
                  payload.analysis?.candidate_match?.display_category ??
                  row.ai_match_display_category,
                ai_match_stage: payload.stage ?? payload.ai_match_stage ?? row.ai_match_stage,
                ai_requirement_counts:
                  requirementCountsFromAnalyzePayload(payload) ?? row.ai_requirement_counts,
                ai_analyzed_at:
                  payload.status === "ANALYZED"
                    ? payload.analyzedAt ?? new Date().toISOString()
                    : row.ai_analyzed_at,
              }
            : row
        )
      );
      if (payload.status === "NEEDS_REVIEW") {
        toast.error(payload.error || "Needs résumé text before analysis");
      } else {
        toast.success(
          `${candidateLabel}: ${mode === "deep" ? "deeper match analysis" : "match analysis"} complete`,
          {
            duration: ACTION_TOAST_DURATION_MS,
          }
        );
      }
    } catch (analyzeError) {
      toast.error(
        analyzeError instanceof Error ? analyzeError.message : "Match analysis failed"
      );
    } finally {
      setMatchAnalyzingId(null);
    }
  }

  async function openApplicantJobs(row: ApplicationRow, anchor: HTMLElement) {
    const key = applicantGroupKey(row);
    const name = applicantName(row);
    const local = row.groupedApplications?.length ? row.groupedApplications : [row];
    const expected = Math.max(Number(row.appliedJobCount ?? 1) || 1, local.length);
    const needsFullFetch = local.length < expected || expected > 1;
    setJobsPopover({
      key,
      anchor,
      name,
      applications: local,
      loading: needsFullFetch,
    });
    if (!needsFullFetch) return;

    try {
      const email = applicantEmail(row).trim().toLowerCase();
      const workerId = resolveApplicationWorkerId(row) || row.worker_id?.trim() || "";
      // Avoid `page` — that hits the unique-applicant list RPC (one row per person).
      // Worker fetch without page returns every application for that worker.
      const params = new URLSearchParams();
      if (workerId) {
        params.set("workerId", workerId);
      } else if (email) {
        params.set("page", "1");
        params.set("pageSize", "50");
        params.set("q", email);
      } else {
        setJobsPopover((current) =>
          current?.key === key ? { ...current, loading: false } : current
        );
        return;
      }
      const response = await screenFetch(`/api/admin/job-applications?${params}`, { cache: "no-store" });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || "Failed to load applications");
      let applications = (payload.applications ?? []) as ApplicationRow[];
      if (!workerId && email) {
        applications = applications.filter(
          (item) => applicantEmail(item).trim().toLowerCase() === email
        );
      }
      if (!applications.length) applications = local;
      // Prefer full worker list; keep any local rows the API omitted (e.g. filters).
      if (workerId && local.length) {
        const byId = new Map(applications.map((item) => [item.id, item]));
        for (const item of local) {
          if (!byId.has(item.id)) byId.set(item.id, item);
        }
        applications = Array.from(byId.values());
      }
      applications = [...applications].sort((a, b) => {
        const aTime = new Date(a.submitted_at || a.created_at).getTime();
        const bTime = new Date(b.submitted_at || b.created_at).getTime();
        return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
      });
      setJobsPopover((current) =>
        current?.key === key ? { ...current, applications, loading: false } : current
      );
    } catch {
      setJobsPopover((current) =>
        current?.key === key ? { ...current, loading: false } : current
      );
    }
  }

  function renderCell(colId: ApplicationColumnId, row: ApplicationRow) {
    switch (colId) {
      case "candidates": {
        const name = applicantName(row);
        const workerId = resolveApplicationWorkerId(row) || row.worker_id || row.id;
        const profileHref = candidateApplicantProfileHref(workerId, { from: "candidates" });
        const appliedJobCount = Number(row.appliedJobCount ?? 1);
        const experience = experienceLabel(row);
        const multiJob = appliedJobCount > 1;
        return (
          <div className="flex w-full min-w-0 items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Link
                href={profileHref}
                className="block truncate text-xs font-semibold leading-4 text-[#374151] hover:underline"
              >
                {name}
              </Link>
              {experience ? (
                <p className="text-[10px] leading-[15px] text-[#6B7280]">{experience}</p>
              ) : null}
            </div>
            {multiJob ? (
              <button
                type="button"
                className="ml-auto inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md bg-[#F7EEDC] px-2 py-0.5 text-xs font-semibold leading-4 text-[#8A5A12] transition-all hover:bg-[#EEDBB8] hover:text-[#684107] hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-[#8A5A12]/30 active:scale-95"
                title={`View all ${appliedJobCount} applications`}
                onClick={(event) => {
                  event.stopPropagation();
                  const same = jobsPopover?.key === applicantGroupKey(row);
                  if (same) {
                    setJobsPopover(null);
                    return;
                  }
                  void openApplicantJobs(row, event.currentTarget);
                }}
              >
                {appliedJobCount}
              </button>
            ) : null}
          </div>
        );
      }
      case "contact": {
        const email = applicantEmail(row);
        const phone = applicantPhone(row);
        return (
          <div className="flex min-w-0 flex-col text-left">
            <span className="truncate text-xs font-medium text-[#334155]">{email || "—"}</span>
            <span className="mt-0.5 truncate text-xs text-[#64748B]">{phone || "—"}</span>
          </div>
        );
      }
      case "jobRole": {
        const role =
          row.job_role ||
          String(one(row.job_requisitions).public_title ?? "").trim() ||
          "—";
        const roleSubtitle =
          row.job_role_subtitle ||
          (Number(row.appliedJobCount ?? 1) > 1
            ? "Latest · match is for this job"
            : "Only job");
        const jobId =
          row.job_requisition_id ||
          String(one(row.job_requisitions).id ?? "").trim();
        const jobHref = jobId ? `/admin_recruiter/jobs/${encodeURIComponent(jobId)}` : null;

        return (
          <div className="flex min-w-0 flex-col text-left">
            {jobHref ? (
              <Link
                href={jobHref}
                className="group block min-w-0 truncate"
                title={role}
                onClick={(e) => e.stopPropagation()}
              >
                <span className="block truncate text-xs font-semibold text-[#012352] transition-colors group-hover:text-[color:var(--brand-primary)] group-hover:underline">
                  {role}
                </span>
                <span className="block truncate text-[10px] leading-[15px] text-[#6B7280]">
                  {roleSubtitle}
                </span>
              </Link>
            ) : (
              <>
                <span className="block truncate text-xs font-medium text-[#334155]" title={role}>
                  {role}
                </span>
                <span className="block truncate text-[10px] leading-[15px] text-[#6B7280]">
                  {roleSubtitle}
                </span>
              </>
            )}
          </div>
        );
      }
      case "status": {
        const label = rowStatusName(row, statusOptions) || "New";
        return (
          <div className="inline-flex justify-center">
            <span className="inline-flex items-center justify-center rounded-full border border-[#CBD5E1] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#334155]">
              {label}
            </span>
          </div>
        );
      }
      case "workType": {
        // SMB FSD A5: only W2 / 1099; EOR and RnR values are never shown.
        const type = isSmb
          ? workTypeForEdition(
              row.work_type?.trim() || String(one(row.job_requisitions).employment_type ?? ""),
              "smb"
            )
          : rowWorkType(row);
        if (!type) {
          return <span className="text-xs text-[#94A3B8]">—</span>;
        }
        const isW2 = type.toUpperCase() === "W2";
        return (
          <div className="inline-flex justify-center">
            <span
              className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-semibold leading-[15px] ${
                isW2 ? "bg-[#DBEAFE] text-[#1D4ED8]" : "bg-[#F3E8FF] text-[#7E22CE]"
              }`}
            >
              {type}
            </span>
          </div>
        );
      }
      case "source": {
        const label = formatApplicationReferenceSourceLabel(row.source);
        if (!label) {
          return <span className="text-xs text-[#94A3B8]">—</span>;
        }
        return (
          <div className="inline-flex justify-center">
            <span
              className={`inline-flex max-w-[180px] truncate items-center justify-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold leading-[15px] ${applicationReferenceSourceTagClassName(row.source)}`}
              title={label}
            >
              {label}
            </span>
          </div>
        );
      }
      case "currentStage": {
        const stageName = rowStageName(row, statusOptions, stageLanes);
        const norm = stageName.toLowerCase().trim();

        let badgeStyle = "bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]"; // Intake / Neutral
        if (norm.includes("interview")) {
          badgeStyle = "bg-[#FEF3C7] text-[#D97706] border-[#FDE68A]";
        } else if (norm.includes("screening")) {
          badgeStyle = "bg-[#FEF9C3] text-[#CA8A04] border-[#FEF08A]";
        } else if (norm.includes("submission")) {
          badgeStyle = "bg-[#EEF2FF] text-[#4F46E5] border-[#C7D2FE]";
        } else if (norm.includes("compliance")) {
          badgeStyle = "bg-[#F5F3FF] text-[#7C3AED] border-[#DDD6FE]";
        } else if (norm.includes("conditional")) {
          badgeStyle = "bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]";
        } else if (norm.includes("offer")) {
          badgeStyle = "bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]";
        } else if (norm.includes("approval")) {
          badgeStyle = "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]";
        } else if (norm.includes("intake")) {
          badgeStyle = "bg-[#F0F9FF] text-[#0284C7] border-[#BAE6FD]";
        }
        return (
          <div className="inline-flex justify-center">
            <span
              className={`inline-flex items-center justify-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeStyle}`}
            >
              {stageName}
            </span>
          </div>
        );
      }
      case "fit": {
        const analyzed = isAnalyzedJobApplication(row);
        const band = listingDisplayFitBand({
          analyzed,
          stage: row.ai_match_stage,
          category: row.ai_match_category,
          displayCategory: row.ai_match_display_category,
          score: row.ai_match_score,
          counts: row.ai_requirement_counts,
        });
        return <ApplicationMatchStatusBadge band={band} deep={row.ai_match_stage === "deep" || row.ai_match_stage === "submission"} />;
      }
      case "dateApplied": {
        const d = new Date(row.submitted_at || row.created_at);
        const formatted = isNaN(d.getTime())
          ? "—"
          : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
        return <span className="text-xs font-medium text-[#475569]">{formatted}</span>;
      }
      case "actions": {
        const menuOpen = rowActionsMenu?.rowId === row.id;
        const busy = statusBusyId === row.id;
        const workerId = resolveApplicationWorkerId(row) || row.worker_id?.trim() || "";
        const aiAnalysisHref = workerId
          ? candidateAiAnalysisHref(workerId, { applicationId: row.id })
          : applicationAiAnalysisHref(row.id, row.job_requisition_id);
        return (
          <div className="inline-flex items-center justify-center gap-1.5">
            <Link
              href={aiAnalysisHref}
              className="inline-flex size-[23px] items-center justify-center rounded-md border border-[#E2E8F0] bg-white transition hover:bg-[#F8FAFC]"
              title="AI Analysis"
              aria-label={`Open AI analysis for ${applicantName(row)}`}
              onClick={(event) => event.stopPropagation()}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/applicants/icon-review.svg" alt="" />
            </Link>
            <button
              type="button"
              className={`inline-flex size-[23px] items-center justify-center rounded-md text-[#64748B] transition hover:bg-[#F1F5F9] ${
                menuOpen ? "bg-[#F1F5F9] ring-1 ring-[#CBD5E1]" : ""
              }`}
              aria-label="More actions"
              title="More actions"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              disabled={busy}
              onClick={(event) => {
                const anchor = event.currentTarget;
                setStatusMenu(null);
                setRowActionsMenu((current) =>
                  current?.rowId === row.id ? null : { rowId: row.id, anchor }
                );
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/applicants/icon-more.svg" alt="" />
            </button>
          </div>
        );
      }
      case "clientName": {
        const clientName = applicationClientName(row);
        if (!clientName) {
          return (
            <span className="block w-full text-center text-sm leading-5 text-[#0F172A]">—</span>
          );
        }
        return (
          <span
            className="block max-w-[200px] truncate text-sm leading-5 text-[#0F172A]"
            title={clientName}
          >
            {clientName}
          </span>
        );
      }
      case "matches":
        return (
          <MatchScoreCell
            status={row.ai_match_status}
            score={row.ai_match_score}
            analyzing={matchAnalyzingId === row.id || bulkAnalyzingIds.has(row.id)}
            onAnalyze={(mode) => void runMatchAnalyze(row.id, mode)}
          />
        );
      case "conf":
        return (
          <RequirementOutcomeCountCell
            tone="conf"
            analyzed={row.ai_match_status === "ANALYZED"}
            value={row.ai_requirement_counts?.confirmed}
          />
        );
      case "verify":
        return (
          <RequirementOutcomeCountCell
            tone="verify"
            analyzed={row.ai_match_status === "ANALYZED"}
            value={row.ai_requirement_counts?.verify}
          />
        );
      case "notMet":
        return (
          <RequirementOutcomeCountCell
            tone="notMet"
            analyzed={row.ai_match_status === "ANALYZED"}
            value={row.ai_requirement_counts?.notMet}
          />
        );
      case "location": {
        const loc = applicantLocation(row);
        return <span className="text-sm leading-5 text-[#0F172A]">{loc || "—"}</span>;
      }
      case "activity":
        return <p className="text-sm leading-5 text-[#475569]">{formatActivity(row)}</p>;
      case "interest": {
        const currentStatus = normalizeApplicationStatus(row.status);
        const busy = statusBusyId === row.id;
        const approveStatus = resolveApproveStatusOption(statusOptions);
        return (
          <div className="inline-flex items-center gap-1 rounded-lg bg-[#F1F5F9] px-1.5 py-1">
            <button
              type="button"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#16A34A] transition hover:bg-white"
              aria-label="Approve candidate"
              title="Approve"
              onClick={() => beginApproveStatusChange(row.id)}
              disabled={busy || Boolean(approveStatus && applicationRowStatusId(row) === approveStatus.id)}
            >
              <Check className="h-4 w-4" strokeWidth={2.25} />
            </button>
            <button
              type="button"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#64748B] transition hover:bg-white"
              aria-label="Mark as maybe"
              title="Maybe"
              onClick={() => beginStatusChangeBySystemKey(row.id, "undecided")}
              disabled={busy || currentStatus === "undecided"}
            >
              <HelpCircle className="h-4 w-4" strokeWidth={2} />
            </button>
            <button
              type="button"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#DC2626] transition hover:bg-white"
              aria-label="Reject candidate"
              title="Reject"
              onClick={() => beginStatusChangeBySystemKey(row.id, "rejected")}
              disabled={busy || currentStatus === "rejected"}
            >
              <X className="h-4 w-4" strokeWidth={2.25} />
            </button>
          </div>
        );
      }
      case "email":
        return <span className="text-sm text-[#475569]">{applicantEmail(row) || "—"}</span>;
      case "workflow":
        return <span className="text-sm text-[#475569]">{workflowName(row)}</span>;
      case "evaluation": {
        const analyzing = matchAnalyzingId === row.id || bulkAnalyzingIds.has(row.id);
        const analyzed = row.ai_match_status === "ANALYZED";
        const analyzedWhen = analyzed ? formatApplicationDate(row.ai_analyzed_at) : null;
        return (
          <div className="text-center">
            <span
              className={`inline-flex items-center justify-center rounded-full px-3 py-1 text-sm font-medium ${
                analyzing
                  ? "bg-[#F1F5F9] text-[#64748B]"
                  : analyzed
                    ? "bg-[#EFF6FF] text-[#2563EB]"
                    : "bg-[#F1F5F9] text-[#64748B]"
              }`}
            >
              {analyzing ? "Analyzing…" : analyzed ? "Analyzed" : "Not Yet"}
            </span>
            {analyzedWhen && analyzedWhen.relative !== "—" ? (
              <p className="mt-1 text-[11px] leading-4 text-[#64748B]" title={analyzedWhen.absolute || undefined}>
                {analyzedWhen.relative}
              </p>
            ) : null}
          </div>
        );
      }
      case "assignee": {
        const name = row.assignedRecruiter?.name?.trim();
        if (!name) return <span className="text-sm text-[#94A3B8]">—</span>;
        return (
          <div className="flex items-center justify-center gap-2">
            <CandidateListAvatar
              name={name}
              photoUrl={row.assignedRecruiter?.profilePhotoUrl}
              size="sm"
            />
            <span className="max-w-[120px] truncate text-sm text-[#475569]" title={name}>
              {name}
            </span>
          </div>
        );
      }
      default:
        return null;
    }
  }

  function renderApplicantCard(row: ApplicationRow) {
    const name = applicantName(row);
    const email = applicantEmail(row);
    const phone = applicantPhone(row);
    const role =
      row.job_role ||
      String(one(row.job_requisitions).public_title ?? "").trim() ||
      "—";
    const workerId = resolveApplicationWorkerId(row) || row.worker_id || row.id;
    const profileHref = candidateApplicantProfileHref(workerId, { from: "candidates" });
    const exp = experienceLabel(row);
    const appliedJobCount = Number(row.appliedJobCount ?? 1);
    const multiJob = appliedJobCount > 1;
    return (
      <div
        key={row.id}
        className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm transition hover:shadow-md"
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className="shrink-0"
                onClick={(event) => event.stopPropagation()}
              >
                <ListTableCheckbox
                  checked={selectedIds.has(row.id)}
                  onChange={() => toggleSelect(row.id)}
                  aria-label={`Select ${name || "applicant"}`}
                />
              </div>
              <CandidateListAvatar name={name || "NA"} />
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Link
                    href={profileHref}
                    className="truncate text-xs font-semibold text-[#374151] hover:underline"
                  >
                    {name}
                  </Link>
                  {multiJob ? (
                    <button
                      type="button"
                      className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md bg-[#F7EEDC] px-2 py-0.5 text-xs font-semibold leading-4 text-[#8A5A12] transition-all hover:bg-[#EEDBB8] hover:text-[#684107] hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-[#8A5A12]/30 active:scale-95"
                      title={`View all ${appliedJobCount} applications`}
                      onClick={(event) => {
                        event.stopPropagation();
                        const same = jobsPopover?.key === applicantGroupKey(row);
                        if (same) {
                          setJobsPopover(null);
                          return;
                        }
                        void openApplicantJobs(row, event.currentTarget);
                      }}
                    >
                      {appliedJobCount}
                    </button>
                  ) : null}
                </div>
                {exp ? <p className="text-[10px] leading-[15px] text-[#6B7280]">{exp}</p> : null}
              </div>
            </div>
            {renderCell("fit", row)}
          </div>

          <div className="mt-3.5 space-y-1 text-xs">
            <p className="font-medium text-[#0F172A]">{role}</p>
            <p className="truncate text-[#64748B]">{email}</p>
            <p className="text-[#94A3B8]">{phone}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {renderCell("workType", row)}
            {renderCell("currentStage", row)}
          </div>
          {renderCell("actions", row)}
        </div>
      </div>
    );
  }

  return (
    <div
      className="box-border flex w-full min-w-0 max-w-full flex-col gap-4 px-3 pb-8 pt-5 sm:gap-5 sm:px-5 sm:pt-[30px] lg:px-8"
      style={brandStyle}
    >
      <div className="flex min-w-0 flex-col items-stretch justify-between gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:gap-4">
        <div className="min-w-0">
          <JobsBreadcrumb page="applicants" currentKey={applicantsBreadcrumbKey} edition={isSmb ? "smb" : "staffing"} className="mb-2" />
          <h1 className="text-[20px] font-semibold leading-7 text-black">
            Applicants
          </h1>
          <p className="text-xs leading-4 text-[#374151]">
            Review applicants and manage their hiring progress
          </p>
        </div>

        {/* Show active job filter selector */}
        {jobOptions.length > 0 && (
          <div className="relative w-full min-w-0 sm:w-auto" ref={jobMenuRef}>
            <button
              type="button"
              onClick={() => setJobMenuOpen((open) => !open)}
              className="inline-flex w-full max-w-full items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155] shadow-sm transition hover:bg-[#F8FAFC] sm:w-auto sm:justify-start"
            >
              <span className="min-w-0 truncate">{jobTitle}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 text-[#94A3B8] transition ${jobMenuOpen ? "rotate-180" : ""}`}
              />
            </button>
            {jobMenuOpen && (
              <div
                className="absolute left-0 right-0 z-40 mt-2 flex max-h-80 flex-col overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-xl sm:left-auto sm:right-0 sm:w-80"
                role="listbox"
              >
                <div className="sticky top-0 z-10 border-b border-[#E5E7EB] bg-white p-2">
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor="applicants-job-dropdown-search">
                      Search jobs
                    </label>
                    <input
                      id="applicants-job-dropdown-search"
                      type="search"
                      value={jobSearch}
                      onChange={(event) => setJobSearch(event.target.value)}
                      placeholder="Search jobs…"
                      autoFocus
                      className="h-9 min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-xs text-[#0F172A] outline-none placeholder:text-[#94A3B8] focus:border-[color:var(--brand-primary)]"
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          event.stopPropagation();
                          if (jobSearch.trim()) setJobSearch("");
                          else setJobMenuOpen(false);
                        }
                      }}
                    />
                    {jobSearch.trim() ? (
                      <button
                        type="button"
                        onClick={() => setJobSearch("")}
                        className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white px-3 text-xs font-semibold text-[#475569] transition hover:bg-[#F8FAFC]"
                      >
                        Reset
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="overflow-y-auto p-2">
                  <button
                    type="button"
                    onClick={() => selectAllJobs()}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <span>All jobs</span>
                    {!jobId && <Check className="h-3.5 w-3.5" style={{ color: primaryColor }} />}
                  </button>
                  {filteredJobOptions.length ? (
                    filteredJobOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => selectJob(opt)}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        <span className="truncate">{opt.public_title || "Untitled job"}</span>
                        {jobId === opt.id && (
                          <Check className="h-3.5 w-3.5" style={{ color: primaryColor }} />
                        )}
                      </button>
                    ))
                  ) : (
                    <p className="px-3 py-6 text-center text-xs text-[#94A3B8]">
                      No jobs match “{jobSearch.trim()}”.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4 Metric Stat Cards matching Figma */}
      <ApplicantsMetricsCards
        loading={metricsLoading}
        error={!metricsLoading && !metricsTimeframesData}
        counts={dynamicMetricsCounts}
        timeframes={metricTimeframes}
        timeframeOptions={metricTimeframeOptions}
        onTimeframeChange={(cardId, timeframe) => {
          setMetricTimeframes((prev) => ({
            ...prev,
            [cardId]: timeframe,
          }));
        }}
        totalApplicants={dynamicMetricsCounts.total}
        shortlistedCount={dynamicMetricsCounts.shortlisted}
        underReviewCount={dynamicMetricsCounts.review}
        hiredCount={dynamicMetricsCounts.hired}
      />

      {/* Search & Filter Toolbar matching Figma */}
      <ApplicantsFilterBar
        isSmb={isSmb}
        applicantQuery={candidateSearchQuery}
        onApplicantQueryChange={setCandidateSearchQuery}
        keywordQuery={keywordQuery}
        onKeywordQueryChange={setKeywordQuery}
        onSearch={handleCommitApplicantSearch}
        onResetSearch={handleResetApplicantKeywordSearch}
        onViewArchivedApplicants={openArchivedApplicantsView}
        viewingArchivedApplicants={viewingArchivedApplicants}
        archivedApplicantsCount={archivedApplicantsCount}
        applicantOverviewHref={applicantOverviewHref}
        roleFilter={roleFilter}
        onRoleFilterChange={(role) => {
          setRoleFilter(role);
          setPage(1);
        }}
        clientFilter={clientFilter}
        onClientFilterChange={(client) => {
          setClientFilter(client);
          setPage(1);
        }}
        matchFilter={matchFilter}
        onMatchFilterChange={(match) => {
          setMatchFilter(match);
          setPage(1);
        }}
        ownerFilter={ownerFilter}
        onOwnerFilterChange={setOwnerFilter}
        highlightMultiJob={highlightMultiJobApplicants}
        onHighlightMultiJobChange={setHighlightMultiJobApplicants}
        onAddApplicant={openAddCandidateModal}
        onMatchToJob={openMatchExistingCandidateModal}
        onOpenAllFilters={() => setEditFiltersOpen(true)}
        onEditColumns={() => setEditColumnsOpen(true)}
        activeFilterCount={activeFilterCount}
        roleOptions={dynamicRoleOptions}
        clientOptions={dynamicClientOptions}
        ownerOptions={dynamicOwnerOptions}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        searching={loading}
      />

      {/* Main Table Container */}
      <div className="w-full overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
        <CandidateBulkSelectionBar
          flushTop
          selectedCount={selectedIds.size}
          eligibleCount={selectedEligibleCount}
          scopeLabel={
            selectedIds.size === 0
              ? undefined
              : allVisibleSelected
                ? `All ${selectedOnPageCount} applicant${selectedOnPageCount === 1 ? "" : "s"} on this page selected`
                : `${selectedIds.size} applicant${selectedIds.size === 1 ? "" : "s"} selected on this page`
          }
          claimBusy={claimBusy}
          archiveBusy={archiveBusy}
          deleteBusy={deleteBusy}
          analyzeBusy={bulkAnalyzeBusy}
          onArchive={() => beginBulkArchiveSelected()}
          onDelete={() => {
            void prepareDeleteConfirm([...selectedIds]);
          }}
          onAnalyze={() => void runBulkMatchAnalyze(selectedAnalyzeIds, "Quick match")}
          onReanalyze={() => void runBulkMatchAnalyze(selectedReanalyzeIds, "Re-quick match")}
          analyzeDisabled={selectedAnalyzeIds.length === 0 || Boolean(matchAnalyzingId)}
          reanalyzeDisabled={selectedReanalyzeIds.length === 0 || Boolean(matchAnalyzingId)}
          onExportCsv={handleExportApplicationsCsv}
          onExportXls={handleExportApplicationsXls}
          exportDisabled={resultTotal === 0 && selectedIds.size === 0}
          hideClaim
          onClear={() => setSelectedIds(new Set())}
        />

        {error ? (
          <div role="alert" className="mx-4 mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {error}
            <button type="button" onClick={() => setApplicationsRefreshNonce((value) => value + 1)} className="ml-3 underline">Try again</button>
          </div>
        ) : null}

        {loading ? (
          <div className="px-4 py-6">
            <CandidatesListSkeleton
              rows={Math.min(pageSize, 8)}
              view="list"
              label="Loading applicants"
            />
          </div>
        ) : error ? null : viewMode === "grid" ? (
          <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:gap-4 sm:p-5 lg:grid-cols-3">
            {displayRows.length === 0 ? (
              <p className="col-span-full px-2 py-16 text-center text-sm text-[#64748B]">
                {highlightMultiJobApplicants
                  ? "No applicants have applied to multiple jobs."
                  : "No applicants match these filters."}
                <button type="button" onClick={handleResetApplicationsSearch} className="mx-auto mt-3 block underline">Clear all filters</button>
              </p>
            ) : (
              displayRows.map((row) => renderApplicantCard(row))
            )}
          </div>
        ) : (
          <>
          {/* BUG-148: stacked cards below 768px; desktop/web list table unchanged at md+ */}
          <div className="grid grid-cols-1 gap-3 p-3 md:hidden">
            {displayRows.length === 0 ? (
              <p className="px-2 py-16 text-center text-sm text-[#64748B]">
                {highlightMultiJobApplicants
                  ? "No applicants have applied to multiple jobs."
                  : "No applicants match these filters."}
                <button type="button" onClick={handleResetApplicationsSearch} className="mx-auto mt-3 block underline">Clear all filters</button>
              </p>
            ) : (
              displayRows.map((row) => renderApplicantCard(row))
            )}
          </div>
          <div className="hidden -mx-px overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch] md:block">
            <table className="min-w-[960px] w-full border-collapse text-left text-sm xl:min-w-full">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC]">
                <tr>
                  <th className="w-12 cursor-pointer px-4 py-3.5 text-center">
                    <ListTableCheckbox
                      checked={allVisibleSelected}
                      indeterminate={someVisibleSelected && !allVisibleSelected}
                      disabled={displayRows.length === 0}
                      onChange={toggleSelectAllVisible}
                      aria-label="Select all applicants on this page"
                    />
                  </th>
                  {listColumns.map((colId) => {
                    const sortable = isApplicationListSortableColumn(colId);
                    const sortActive = sortable && listSort.column === colId;
                    return (
                      <th
                        key={colId}
                        className={`px-3 py-3.5 text-sm font-semibold uppercase tracking-wider text-[#475569] ${applicationListColumnClassName(colId)}`}
                        aria-sort={
                          sortActive
                            ? listSort.direction === "asc"
                              ? "ascending"
                              : "descending"
                            : undefined
                        }
                      >
                        {sortable ? (
                          <ListSortableHeader
                            label={applicationColumnLabel(colId)}
                            align={applicationListHeaderAlign(colId)}
                            active={Boolean(sortActive)}
                            direction={listSort.direction}
                            onSort={() => handleListColumnSort(colId)}
                            className="text-sm font-semibold uppercase tracking-wider text-[#475569]"
                            iconClassName="size-3.5"
                          />
                        ) : (
                          applicationColumnLabel(colId)
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {displayRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={listColumns.length + 1}
                      className={`px-4 text-center text-sm text-[#64748B] ${
                        highlightMultiJobApplicants ? "py-24" : "py-16"
                      }`}
                    >
                      {highlightMultiJobApplicants
                        ? "No applicants have applied to multiple jobs."
                        : "No applicants match these filters."}
                      <button type="button" onClick={handleResetApplicationsSearch} className="mx-auto mt-3 block underline">Clear all filters</button>
                    </td>
                  </tr>
                ) : (
                  displayRows.map((row) => {
                    const workerId = resolveApplicationWorkerId(row) || row.worker_id || row.id;
                    const profileHref = candidateApplicantProfileHref(workerId, {
                      from: "candidates",
                    });
                    return (
                      <tr
                        key={row.id}
                        className="cursor-pointer align-middle transition-colors hover:bg-[#F8FAFC]"
                        onClick={(event) => {
                          const target = event.target as HTMLElement | null;
                          if (
                            target?.closest(
                              "a,button,input,select,textarea,label,[role='menu'],[role='menuitem'],[data-row-no-nav]"
                            )
                          ) {
                            return;
                          }
                          router.push(profileHref);
                        }}
                      >
                        <td
                          className="cursor-pointer px-4 py-3 text-center align-middle"
                          data-row-no-nav
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleSelect(row.id);
                          }}
                        >
                          <ListTableCheckbox
                            checked={selectedIds.has(row.id)}
                            onChange={() => toggleSelect(row.id)}
                            aria-label={`Select ${applicantName(row)}`}
                          />
                        </td>
                        {listColumns.map((colId) => (
                          <td
                            key={colId}
                            className={`px-3 py-3 align-middle ${applicationListColumnClassName(colId)}`}
                          >
                            {renderCell(colId, row)}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          </>
        )}

        {/* Footer pagination — ellipsis pattern for large page counts (1 … 3 4 5 … N) */}
        <div className="flex flex-col gap-3 rounded-b-2xl border-t border-[#E2E8F0] bg-white px-3 py-3.5 pb-6 sm:px-5 sm:pb-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center justify-between gap-3 lg:justify-start">
            <p className="min-w-0 text-xs font-medium text-[#64748B]" aria-busy={loading}>
              {loading || page > totalPages ? "Refreshing applicants…" : <>
              Showing{" "}
              <span className="font-semibold text-[#0F172A]">
                {resultTotal === 0 || displayRows.length === 0
                  ? "0"
                  : `${pageStart}–${pageEnd}`}
              </span>{" "}
              of <span className="font-semibold text-[#0F172A]">{displayTotal}</span> results
              </>}
            </p>
            <div className="shrink-0 lg:hidden">
              <ListPaginationShowLabel
                pageSize={pageSize}
                options={PAGE_SIZE_OPTIONS}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            </div>
          </div>

          <div className="flex min-w-0 flex-col items-stretch gap-2.5 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
            <div className="hidden shrink-0 lg:block">
              <ListPaginationShowLabel
                pageSize={pageSize}
                options={PAGE_SIZE_OPTIONS}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            </div>

            <div className="flex w-full min-w-0 justify-center overflow-x-auto overscroll-x-contain [-webkit-overflow-scrolling:touch] sm:w-auto sm:justify-end sm:overflow-visible">
              <ListPaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setPage}
              />
            </div>
          </div>
        </div>
      </div>

      {jobsPopover ? (
        <ApplicantJobsPopover
          anchor={jobsPopover.anchor}
          applicantName={jobsPopover.name}
          applications={jobsPopover.applications}
          loading={jobsPopover.loading}
          onClose={() => {
            setJobsPopover(null);
            setRowActionsMenu(null);
          }}
          resolveStage={(appRow) => rowStageName(appRow as ApplicationRow, statusOptions, stageLanes)}
          actionsMenuRowId={rowActionsMenu?.rowId ?? null}
          onOpenRowActions={(appRow, menuAnchor) => {
            setStatusMenu(null);
            setRowActionsMenu((current) =>
              current?.rowId === appRow.id ? null : { rowId: appRow.id, anchor: menuAnchor }
            );
          }}
        />
      ) : null}

      {highlightMultiJobApplicants && multiJobApplicantCount > 0 ? (
        <MultiJobApplicantsBanner
          count={multiJobApplicantCount}
          onViewAll={handleViewAllMultiJobApplicants}
        />
      ) : null}

      <ColumnsEditorModal
        key={editColumnsOpen ? "application-cols-open" : "application-cols-closed"}
        open={editColumnsOpen}
        onOpenChange={setEditColumnsOpen}
        options={
          isSmb
            ? APPLICATION_EDITABLE_COLUMNS.filter((col) => col.id !== "clientName")
            : APPLICATION_EDITABLE_COLUMNS
        }
        value={listColumnOrder.filter((id) => id !== "actions" && (!isSmb || id !== "clientName"))}
        defaultValue={DEFAULT_APPLICATION_COLUMNS.filter((id) => id !== "actions" && (!isSmb || id !== "clientName"))}
        title="Edit Columns"
        description="Choose which columns appear in the candidates list and drag to reorder them."
        onSave={(order) => {
          const next = ensureActionsLast(order);
          setListColumnOrder(next);
          saveApplicationColumnOrder(next);
        }}
      />

      <EditApplicationsFiltersModal
        key={editFiltersOpen ? "application-filters-open" : "application-filters-closed"}
        open={editFiltersOpen}
        onOpenChange={setEditFiltersOpen}
        isSmb={isSmb}
        value={editFiltersValue}
        sortBy={sortBy}
        onSortByChange={handleSortByChange}
        options={{
          statuses: listingStatusOptions,
          stages: listingStageOptions,
          locations: locationOptions,
          workflows: workflowOptions,
          jobs: listingJobOptions,
          showJobFilter: !jobId,
          clients: dynamicClientOptions,
          assignees: dynamicOwnerOptions,
        }}
        onSave={handleSaveEditFilters}
        onClear={handleResetApplicationsSearch}
      />

      {rowActionsMenu ? (
        <CandidateRowActionsMenu
          anchor={rowActionsMenu.anchor}
          analyzing={
            matchAnalyzingId === rowActionsMenu.rowId || bulkAnalyzingIds.has(rowActionsMenu.rowId)
          }
          isAnalyzed={
            findApplicationRow(rowActionsMenu.rowId)?.ai_match_status === "ANALYZED"
          }
          archived={(() => {
            const row = findApplicationRow(rowActionsMenu.rowId);
            return row ? isRowArchived(row, statusOptions) : false;
          })()}
          resumeUploading={Boolean(updateResumeApplicationId)}
          onClose={() => setRowActionsMenu(null)}
          onAnalyze={(mode) => {
            void runMatchAnalyze(rowActionsMenu.rowId, mode);
          }}
          onUpdateResume={() => beginUpdateResume(rowActionsMenu.rowId)}
          onArchive={() => beginArchiveCandidate(rowActionsMenu.rowId)}
          onUnarchive={() => beginUnarchiveCandidate(rowActionsMenu.rowId)}
          onMessage={() => {
            const row = findApplicationRow(rowActionsMenu.rowId);
            if (!row) return;
            const workerId = resolveApplicationWorkerId(row);
            if (!workerId) {
              toast.error("Candidate profile is not linked yet");
              return;
            }
            setActionTargetRowId(row.id);
            setMessageOpen(true);
          }}
          onCall={() => {
            const row = findApplicationRow(rowActionsMenu.rowId);
            if (!row) return;
            const workerId = resolveApplicationWorkerId(row);
            if (!workerId) {
              toast.error("Candidate profile is not linked yet");
              return;
            }
            setActionTargetRowId(row.id);
            setCallOpen(true);
          }}
          onSetupInterview={() => {
            const row = findApplicationRow(rowActionsMenu.rowId);
            if (!row) return;
            const workerId = resolveApplicationWorkerId(row);
            if (!workerId) {
              toast.error("Candidate profile is not linked yet");
              return;
            }
            setActionTargetRowId(row.id);
            setInterviewError(null);
            setInterviewOpen(true);
          }}
          onAssignRecruiter={() => {
            const row = findApplicationRow(rowActionsMenu.rowId);
            if (!row) return;
            void openAssignRecruiter(row);
          }}
          onViewStatusHistory={() => {
            const row = findApplicationRow(rowActionsMenu.rowId);
            if (!row) return;
            void openStatusHistory(row);
          }}
          onDeleteCandidate={() => beginDeleteCandidate(rowActionsMenu.rowId)}
        />
      ) : null}

      <AssignRecruiterModal
        open={Boolean(assignRecruiterTarget)}
        candidateName={
          assignRecruiterTarget ? applicantName(assignRecruiterTarget) : "Candidate"
        }
        currentAssigneeId={assignRecruiterTarget?.assigned_recruiter_user_id ?? null}
        members={assignRecruiterMembers}
        membersLoading={assignRecruiterMembersLoading}
        busy={assignRecruiterBusy}
        error={assignRecruiterError}
        onOpenChange={(open) => {
          if (assignRecruiterBusy) return;
          if (!open) {
            setAssignRecruiterTarget(null);
            setAssignRecruiterError(null);
          }
        }}
        onAssign={(assigneeUserId) => void confirmAssignRecruiter(assigneeUserId)}
      />

      {statusMenu ? (
        <StatusDropdownPortal
          options={(() => {
            const menuRow = rows.find((row) => row.id === statusMenu.rowId);
            const source = String(
              one(menuRow?.job_requisitions ?? null).source_type ?? job?.source_type ?? ""
            );
            return filterApplicationStatusesForSource(
              selectableStatusOptions,
              source,
              menuRow ? rowStatusId(menuRow) : null
            );
          })()}
          currentStatusId={(() => {
            const menuRow = rows.find((row) => row.id === statusMenu.rowId);
            return menuRow ? rowStatusId(menuRow) : null;
          })()}
          anchor={statusMenu.anchor}
          busy={statusBusyId === statusMenu.rowId}
          onClose={() => setStatusMenu(null)}
          onSelect={(option) => beginStatusChange(statusMenu.rowId, option)}
        />
      ) : null}

      <ApplicationStatusChangeModal
        open={Boolean(pendingStatusChange)}
        candidateName={
          pendingStatusChange
            ? applicantName(
                rows.find((row) => row.id === pendingStatusChange.applicationId) ??
                  ({
                    id: pendingStatusChange.applicationId,
                    status: "new",
                    created_at: "",
                    submitted_at: null,
                    job_requisition_id: "",
                    workflow_id: "",
                    applicant_workflow_instance_id: "",
                    job_requisitions: null,
                    onboarding_flows: null,
                    applicant_profiles: { first_name: "Candidate", last_name: "" },
                  } as ApplicationRow)
              )
            : ""
        }
        fromLabel={pendingStatusChange?.fromLabel ?? ""}
        toLabel={pendingStatusChange?.toOption.name ?? ""}
        note={statusChangeNote}
        busy={Boolean(pendingStatusChange && statusBusyId === pendingStatusChange.applicationId)}
        onNoteChange={setStatusChangeNote}
        onCancel={() => {
          if (statusBusyId) return;
          setPendingStatusChange(null);
          setStatusChangeNote("");
        }}
        onConfirm={() => void confirmStatusChange()}
      />

      <ApplicationStatusHistoryDialog
        open={Boolean(historyDialog)}
        candidateName={historyDialog?.candidateName ?? ""}
        loading={historyLoading}
        error={historyError}
        history={historyEntries}
        onClose={() => {
          setHistoryDialog(null);
          setHistoryEntries([]);
          setHistoryError(null);
        }}
      />

      <ArchiveApplicantConfirmModal
        open={archiveConfirmOpen}
        busy={archiveBusy}
        subjectLabel={pendingArchiveLabel}
        count={pendingArchiveIds.length || 1}
        onCancel={() => {
          if (archiveBusy) return;
          setArchiveConfirmOpen(false);
          setPendingArchiveIds([]);
        }}
        onConfirm={() => void confirmPendingArchive()}
      />

      <BulkDeleteConfirmModal
        open={deleteConfirmOpen}
        entity="candidate"
        count={
          deleteJobChoices.length > 1
            ? deleteAllForCandidate
              ? deleteJobChoices.length
              : 1
            : pendingDeleteIds.length > 0
              ? pendingDeleteIds.length
              : selectedIds.size
        }
        title={
          deleteJobChoices.length > 1
            ? deleteAllForCandidate
              ? "Delete all applications?"
              : "Delete application?"
            : undefined
        }
        description={
          deleteJobChoices.length > 1 ? (
            <p>
              {deleteAllForCandidate ? (
                <>
                  Are you sure you want to delete{" "}
                  <span className="font-semibold text-[#101828]">
                    all {deleteJobChoices.length} applications
                    {deleteCandidateLabel ? ` for ${deleteCandidateLabel}` : ""}
                  </span>
                  ? This action cannot be undone.
                </>
              ) : (
                <>
                  Are you sure you want to delete the application for{" "}
                  <span className="font-semibold text-[#101828]">
                    {deleteJobChoices.find((c) => c.applicationId === deleteSelectedApplicationId)
                      ?.jobTitle || "this job"}
                  </span>
                  {deleteCandidateLabel ? (
                    <>
                      {" "}
                      (
                      <span className="font-semibold text-[#101828]">{deleteCandidateLabel}</span>)
                    </>
                  ) : null}
                  ? This action cannot be undone.
                </>
              )}
            </p>
          ) : undefined
        }
        busy={deleteBusy || deleteScopeLoading}
        error={deleteError}
        extraContent={
          deleteJobChoices.length > 1 || deleteScopeLoading ? (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="delete-application-job"
                  className="mb-1.5 block text-sm font-medium text-[#475569]"
                >
                  Job
                </label>
                <select
                  id="delete-application-job"
                  value={deleteAllForCandidate ? "all" : deleteSelectedApplicationId}
                  disabled={deleteBusy || deleteScopeLoading || deleteAllForCandidate}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (next === "all") {
                      setDeleteAllForCandidate(true);
                      return;
                    }
                    setDeleteAllForCandidate(false);
                    setDeleteSelectedApplicationId(next);
                  }}
                  className="h-10 w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-sm text-[#334155] outline-none focus:border-[#DC2626] disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:opacity-80"
                >
                  {deleteAllForCandidate ? (
                    <option value="all">All</option>
                  ) : (
                    deleteJobChoices.map((choice) => (
                      <option key={choice.applicationId} value={choice.applicationId}>
                        {choice.jobTitle}
                      </option>
                    ))
                  )}
                </select>
                {deleteScopeLoading ? (
                  <p className="mt-1.5 text-xs text-[#94A3B8]">Loading jobs…</p>
                ) : null}
              </div>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm text-[#334155]">
                <input
                  type="checkbox"
                  checked={deleteAllForCandidate}
                  disabled={deleteBusy || deleteScopeLoading}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setDeleteAllForCandidate(checked);
                    if (!checked && !deleteSelectedApplicationId && deleteJobChoices[0]) {
                      setDeleteSelectedApplicationId(deleteJobChoices[0].applicationId);
                    }
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#DC2626] focus:ring-[#DC2626]"
                />
                <span>
                  Delete all applications
                  {deleteCandidateLabel ? ` for ${deleteCandidateLabel}` : " for this candidate"}
                  {deleteJobChoices.length > 1 ? ` (${deleteJobChoices.length})` : ""}
                </span>
              </label>
            </div>
          ) : null
        }
        onCancel={() => {
          if (deleteBusy) return;
          setDeleteConfirmOpen(false);
          setPendingDeleteIds([]);
          setDeleteError(null);
          resetDeleteScopeState();
        }}
        onConfirm={() => void handleConfirmDeleteCandidates()}
      />

      {(() => {
        const target = updateResumeApplicationId
          ? findApplicationRow(updateResumeApplicationId) ?? null
          : null;
        if (!updateResumeApplicationId) return null;
        const nameParts = target
          ? applicantNameParts(target)
          : { firstName: "", lastName: "" };
        return (
          <UpdateResumeModal
            open
            applicationId={updateResumeApplicationId}
            candidateName={target ? applicantName(target) : ""}
            initialFirstName={nameParts.firstName}
            initialLastName={nameParts.lastName}
            onClose={() => setUpdateResumeApplicationId(null)}
            onUpdated={(result) => handleResumeUpdated(updateResumeApplicationId, result)}
          />
        );
      })()}

      <ClaimCandidatesConfirmModal
        open={claimConfirmOpen}
        selectedCount={selectedIds.size}
        eligibleCount={selectedEligibleCount}
        excludedCount={Math.max(0, selectedIds.size - selectedEligibleCount)}
        recruiterName={currentUserName?.trim() || "You"}
        busy={claimBusy}
        error={claimError}
        onCancel={() => {
          if (claimBusy) return;
          setClaimConfirmOpen(false);
          setClaimError(null);
        }}
        onConfirm={() => void confirmClaimCandidates()}
      />

      <AddCandidateModal
        open={addCandidateOpen}
        onClose={() => setAddCandidateOpen(false)}
        jobId={jobId}
        jobTitle={jobTitle}
        jobLocation={jobLocation !== "—" ? jobLocation : null}
        jobOptions={jobOptions.filter((option) => option.status === "open").map((option) => ({
          id: option.id,
          title: option.public_title?.trim() || "Untitled job",
        }))}
        onSuccess={() => {
          setLoading(true);
          setMetricsLoading(true);
          setPage(1);
          // Reset to "all" tab and sort by newest to show the newly added applicant first
          setActiveTab("all");
          setListSort({ column: "dateApplied", direction: "desc" });
          setApplicationsRefreshNonce((value) => value + 1);
        }}
      />

      <ImportCandidatesModal
        open={importCandidatesOpen}
        jobId={jobId}
        onClose={() => setImportCandidatesOpen(false)}
        onImported={() => {
          setImportCandidatesOpen(false);
          setApplicationsRefreshNonce((value) => value + 1);
        }}
      />

      <SuccessModal
        open={resumeSuccessOpen}
        onClose={() => setResumeSuccessOpen(false)}
        title="Success!"
        message="Resume updated successfully."
        size="large"
        actionLabel="Close"
        onAction={() => setResumeSuccessOpen(false)}
      />

      <ErrorModal
        open={resumeErrorOpen}
        onClose={() => {
          setResumeErrorOpen(false);
          setResumeErrorMessage("");
        }}
        title="Upload failed"
        message={resumeErrorMessage || "Failed to upload resume. Please try again."}
      />

      {(() => {
        const target = actionRow();
        if (!target) return null;
        const workerId = resolveApplicationWorkerId(target);
        if (!workerId) return null;
        const name = applicantName(target);
        const email = applicantEmail(target);
        const phone = applicantPhone(target);
        return (
          <>
            <CandidateCommunicationDialog
              open={messageOpen}
              onClose={() => {
                setMessageOpen(false);
                setActionTargetRowId(null);
              }}
              workerId={workerId}
              candidateName={name}
              email={email || null}
              phone={phone || null}
            />
            <AddCallLogModal
              open={callOpen}
              workerId={workerId}
              candidateName={name}
              onClose={() => {
                setCallOpen(false);
                setActionTargetRowId(null);
              }}
            />
            <ScheduleInterviewModal
              open={interviewOpen}
              applicants={[
                {
                  id: workerId,
                  name,
                  status: normalizeApplicationStatus(target.status),
                },
              ]}
              submitting={interviewSubmitting}
              error={interviewError}
              onClose={() => {
                setInterviewOpen(false);
                setInterviewError(null);
                setActionTargetRowId(null);
              }}
              onSubmit={(payload) => void handleScheduleInterview(payload)}
              fixedWorkerId={workerId}
              fixedApplicantName={name}
              fixedApplicationId={target.id}
            />
          </>
        );
      })()}
    </div>
  );
}

export default withScreenCache<NonNullable<Parameters<typeof JobApplicationsClient>[0]>>("candidates", JobApplicationsClient, "JobApplicationsClient.rows");
