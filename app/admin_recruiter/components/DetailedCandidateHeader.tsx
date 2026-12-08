"use client";

import { ChevronLeft, ClipboardList, /* Link2, Loader2, */ Mail, MapPin, Phone } from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { isOfferAcceptanceStep } from "@/lib/onboarding/offer-acceptance";
import type { CandidateWorkflowPhaseView } from "@/lib/onboarding/candidate-workflow-phase-view";
import type { WorkflowStepInspection } from "@/lib/onboarding/candidate-workflow-step-inspection";
import { staffFetchInit } from "@/lib/staff-auth-headers";
import { usePathModulePermission } from "@/lib/admin/hooks/use-staff-module-access";
import { dispatchCandidatePipelineRefresh } from "@/lib/admin/candidate-pipeline-events";
const CandidateWorkflowStepModal = dynamic(() => import("./CandidateWorkflowStepModal"), { ssr: false });
// import BrandedSvgIcon from "@/app/components/BrandedSvgIcon";
import CandidateAvatarIcon from "./CandidateAvatarIcon";
import UpdateAssignedWorkflowControl from "./UpdateAssignedWorkflowControl";
import {
  candidateApplicantProfileHref,
  candidateDetailPreHireHref,
  candidateLegacyProfileHref,
} from "@/app/admin_recruiter/candidates/candidate-links";
import { JobsBreadcrumb, type JobsBreadcrumbPage } from "@/app/admin_recruiter/jobs/JobsBreadcrumb";
import type { RecruiterNavContext } from "@/lib/admin/recruiter-navigation-context";
// import { useResendApplicationStatusLink } from "@/app/admin_recruiter/hooks/useResendApplicationStatusLink";
// import {
//   candidateDetailAiAnalysisHref,
// } from "@/app/admin_recruiter/candidates/candidate-links";

type DetailedCandidateHeaderProps = {
  name: string;
  role: string;
  /** When set, `role` renders as a link (applied job → job details). */
  roleHref?: string | null;
  /** Override name link; defaults to legacy /candidates/[id]?from=candidates when workerId is set. */
  nameHref?: string | null;
  loading?: boolean;
  profilePhotoUrl?: string | null;
  workerId?: string | null;
  candidateEmail?: string | null;
  phone?: string | null;
  location?: string | null;
  statusLabel?: string | null;
  applicationDate?: string | null;
  jobId?: string | null;
  source?: string | null;
  progressPercent?: number | null;
  progressInProgress?: number | null;
  progressUpcoming?: number | null;
  progressDate?: string | null;
  onMessageClick?: () => void;
  messageDisabled?: boolean;
  /**
   * When false, hire/workflow actions stay hidden and Message is disabled.
   * Candidates with no job application should not get Offer / Update workflow.
   */
  hasApplication?: boolean;
  onResendStatusClick?: () => void;
  resendStatusDisabled?: boolean;
  resendingStatus?: boolean;
  /** Override AI analysis URL; defaults to worker AI overview when workerId is set. */
  aiAnalysisHref?: string | null;
  /** Shell-owned chrome; page-level copies are hidden when shell chrome is active. */
  persistent?: boolean;
  backHref?: string | null;
  navContext?: RecruiterNavContext;
  breadcrumbPage?: Extract<JobsBreadcrumbPage, "applicant" | "ai-analysis" | "hiring-journey">;
  contextJobId?: string | null;
  contextJobTitle?: string | null;
  currentBreadcrumbKey?: string;
};

const outlineBtn =
  "inline-flex h-8 items-center justify-center gap-1 rounded-md border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#012352] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50";

export default function DetailedCandidateHeader({
  name,
  role,
  roleHref = null,
  nameHref = null,
  loading = false,
  profilePhotoUrl,
  workerId,
  candidateEmail,
  phone,
  location,
  statusLabel,
  applicationDate,
  jobId,
  source,
  progressPercent,
  progressInProgress,
  progressUpcoming,
  progressDate,
  onMessageClick,
  messageDisabled = false,
  hasApplication = true,
  persistent = false,
  backHref = null,
  navContext,
  breadcrumbPage,
  contextJobId = null,
  contextJobTitle = null,
  currentBreadcrumbKey,
  // onResendStatusClick,
  // resendStatusDisabled,
  // resendingStatus,
  // aiAnalysisHref,
}: DetailedCandidateHeaderProps) {
  const { canEdit } = usePathModulePermission("hiring");
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerLoading, setOfferLoading] = useState(false);
  const [offerError, setOfferError] = useState<string | null>(null);
  const [offerInspection, setOfferInspection] = useState<WorkflowStepInspection | null>(null);
  const offerRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    setOfferOpen(false);
    setOfferLoading(false);
    setOfferInspection(null);
    return () => offerRequest.current?.abort();
  }, [workerId]);

  async function openOffer() {
    if (!workerId || !hasApplication || !canEdit) return;
    offerRequest.current?.abort();
    const controller = new AbortController();
    offerRequest.current = controller;
    setOfferOpen(true);
    setOfferLoading(true);
    setOfferError(null);
    setOfferInspection(null);
    try {
      const init = { ...(await staffFetchInit()), cache: "no-store" as const,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) };
      const base = `/api/admin/candidates/${encodeURIComponent(workerId)}`;
      const applicationId = new URLSearchParams(window.location.search).get("applicationId");
      const phaseResponse = await fetch(`${base}/workflow-phases${applicationId ? `?applicationId=${encodeURIComponent(applicationId)}` : ""}`, init);
      const view = await phaseResponse.json() as CandidateWorkflowPhaseView & { error?: string };
      if (!phaseResponse.ok) throw new Error(view.error || "Could not load the assigned offer.");
      const offerSteps = view.preHire?.steps.filter(isOfferAcceptanceStep) ?? [];
      const step = offerSteps.find(row => row.status !== "completed") ?? offerSteps[0];
      if (!step) throw new Error("No Offer Acceptance step is assigned. Add it to this application's workflow before sending an offer.");
      const response = await fetch(`${base}/workflow-steps/${encodeURIComponent(step.id)}`, init);
      const inspection = await response.json() as WorkflowStepInspection & { error?: string };
      if (!response.ok) throw new Error(inspection.error || "Could not load the offer details.");
      if (!controller.signal.aborted) setOfferInspection(inspection);
    } catch (error) {
      if (!controller.signal.aborted) setOfferError(error instanceof Error ? error.message : "Could not load the assigned offer.");
    } finally {
      if (!controller.signal.aborted) setOfferLoading(false);
    }
  }
  // Header actions: Update assigned workflow / Hiring journey / Message / Send Offer.
  // Resend status link + AI analysis overview stay available on their tabs; commented here to match Figma.
  // const internalResend = useResendApplicationStatusLink(workerId);
  // const showResendStatus = Boolean(workerId?.trim());
  // const resendHandler = onResendStatusClick ?? internalResend.resend;
  // const resending = resendingStatus ?? internalResend.resending;
  // const resendDisabled =
  //   resendStatusDisabled ?? (!candidateEmail?.trim() || loading || resending);
  // const resolvedAiHref =
  //   typeof aiAnalysisHref === "string" && aiAnalysisHref.trim()
  //     ? aiAnalysisHref.trim()
  //     : workerId?.trim()
  //       ? candidateDetailAiAnalysisHref(workerId.trim())
  //       : null;
  const hiringJourneyHref = workerId?.trim()
    ? candidateDetailPreHireHref(workerId.trim(), navContext)
    : null;
  const resolvedBackHref = backHref?.trim() || "/admin_recruiter/applications";
  const applicantProfileBreadcrumbHref = workerId?.trim()
    ? candidateApplicantProfileHref(workerId.trim(), navContext)
    : null;

  const displayName = loading ? "Loading..." : name.trim() || "Applicant";
  const displayRole = loading ? "—" : role.trim() || "—";
  const resolvedNameHref = (() => {
    if (loading) return null;
    if (typeof nameHref === "string" && nameHref.trim()) return nameHref.trim();
    const id = workerId?.trim();
    if (!id) return null;
    return candidateLegacyProfileHref(id, {
      from: navContext?.from || "candidates",
      jobId: navContext?.jobId,
    });
  })();
  const resolvedRoleHref =
    !loading && displayRole !== "—" && typeof roleHref === "string" && roleHref.trim()
      ? roleHref.trim()
      : null;
  const displayEmail = candidateEmail?.trim() || "—";
  const displayPhone = phone?.trim() || "—";
  const displayLocation = location?.trim() || "—";
  const displayStatus = statusLabel?.trim() || null;
  const percent = Math.max(0, Math.min(100, Math.round(progressPercent ?? 0)));

  const hasBreadcrumb = Boolean(breadcrumbPage && workerId?.trim() && !loading);

  return (
    <div
      className="mb-5 w-full min-w-0 max-w-full space-y-3 overflow-x-hidden"
      {...(persistent ? { "data-candidate-detail-chrome": "header" } : { "data-candidate-page-header": "" })}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        {hasBreadcrumb && breadcrumbPage && workerId?.trim() ? (
          <JobsBreadcrumb
            page={breadcrumbPage}
            jobId={contextJobId}
            jobTitle={contextJobTitle}
            applicantId={workerId.trim()}
            applicantName={displayName}
            applicantHref={applicantProfileBreadcrumbHref}
            currentKey={currentBreadcrumbKey}
            showRecent={breadcrumbPage !== "applicant"}
            className="mb-0 min-w-0"
          />
        ) : (
          <Link
            href={resolvedBackHref}
            className="inline-flex items-center gap-1 text-sm font-medium text-[#6B7280] transition-colors hover:text-[color:var(--brand-primary)]"
            title={contextJobTitle ? `Back to ${contextJobTitle} applicants` : "Back to Applicants"}
          >
            <ChevronLeft className="size-4" aria-hidden />
            Back
          </Link>
        )}
        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
        {workerId?.trim() && !loading && hasApplication ? (
          <UpdateAssignedWorkflowControl
            workerId={workerId.trim()}
            buttonClassName={outlineBtn}
          />
        ) : null}
        {hiringJourneyHref && !loading ? (
          <Link
            href={hiringJourneyHref}
            className={outlineBtn}
            title="View hiring journey"
          >
            <ClipboardList className="size-3.5" aria-hidden />
            Hiring journey
          </Link>
        ) : null}
        <button
          type="button"
          onClick={onMessageClick}
          disabled={!onMessageClick || messageDisabled || loading || !hasApplication}
          className={outlineBtn}
          title={
            !hasApplication
              ? loading ? "Loading candidate application…" : "Available after the candidate has a job application"
              : onMessageClick
                ? undefined
                : "Open profile to message"
          }
        >
          <Mail className="size-3.5" aria-hidden />
          Message
        </button>
        {hasApplication && !loading ? (
          <button
            type="button"
            disabled={!workerId || !canEdit || offerLoading}
            onClick={() => void openOffer()}
            title={!canEdit ? "Offer actions require edit access" : "Review offer details before sending"}
            className="inline-flex h-8 items-center justify-center rounded-md px-3 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-70"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            Send Offer
          </button>
        ) : null}
        {offerOpen ? <CandidateWorkflowStepModal open={offerOpen} onOpenChange={open => {
          setOfferOpen(open);
          if (!open) { offerRequest.current?.abort(); setOfferLoading(false); }
        }} loading={offerLoading} error={offerError} inspection={offerInspection} workerId={workerId ?? undefined}
          onStepUpdated={() => { if (workerId) dispatchCandidatePipelineRefresh(workerId); }} /> : null}
        {/* {showResendStatus ? (
          <button type="button" onClick={() => void resendHandler()} disabled={resendDisabled} className={outlineBtn}>
            {resending ? <Loader2 className="size-3.5 animate-spin" /> : <Link2 className="size-3.5" />}
            Resend status link
          </button>
        ) : null} */}
        {/* {resolvedAiHref && !loading ? (
          <Link href={resolvedAiHref} className={outlineBtn}>
            <BrandedSvgIcon src="/ai-icon.svg" className="size-3.5" color="var(--brand-primary)" />
            View AI analysis overview
          </Link>
        ) : null} */}
        </div>
      </div>

      <div className="grid min-w-0 max-w-full gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(260px,350px)]">
        <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-[#E5E7EB] bg-white p-3 max-[599px]:p-3 sm:p-5">
          <div className="flex min-w-0 flex-col gap-4 sm:gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 items-start gap-3 max-[599px]:gap-2.5 sm:gap-4">
              <div className="relative shrink-0">
                <CandidateAvatarIcon
                  photoUrl={profilePhotoUrl}
                  name={displayName}
                  className="h-16 w-16 rounded-full text-2xl max-[599px]:h-14 max-[599px]:w-14 max-[599px]:text-xl sm:h-[100px] sm:w-[100px] sm:text-3xl"
                />
              </div>
              <div className="min-w-0 flex-1 overflow-hidden space-y-3">
                <div className="flex min-w-0 flex-wrap items-start gap-2 sm:gap-3">
                  <div className="min-w-0 flex-1 overflow-hidden">
                    {resolvedNameHref ? (
                      <Link
                        href={resolvedNameHref}
                        className="block break-words text-xl font-semibold leading-7 text-[#012352] underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none max-[599px]:text-[15px] max-[599px]:leading-5"
                        title="View applicant profile"
                      >
                        {displayName}
                      </Link>
                    ) : (
                      <h1 className="break-words text-xl font-semibold leading-7 text-[#012352] max-[599px]:text-[15px] max-[599px]:leading-5">
                        {displayName}
                      </h1>
                    )}
                    {resolvedRoleHref ? (
                      <Link
                        href={resolvedRoleHref}
                        className="mt-0.5 block break-words text-sm font-medium text-[#001A46] underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none max-[599px]:text-xs"
                        title="View job details"
                      >
                        {displayRole}
                      </Link>
                    ) : (
                      <p className="mt-0.5 break-words text-sm text-[#6B7280] max-[599px]:text-xs">
                        {displayRole}
                      </p>
                    )}
                  </div>
                  <span className="inline-flex shrink-0 rounded bg-[#EFF6FF] px-2.5 py-1 text-xs font-medium text-[#1D4ED8]">
                    Applicant
                  </span>
                </div>
                <div className="min-w-0 space-y-1.5 text-sm text-[#374151] max-[599px]:text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <Mail className="size-[18px] shrink-0 text-[color:var(--brand-primary)]" aria-hidden />
                    <span className="min-w-0 break-all">{displayEmail}</span>
                  </div>
                  <div className="flex min-w-0 items-center gap-2">
                    <Phone className="size-[18px] shrink-0 text-[color:var(--brand-primary)]" aria-hidden />
                    <span className="min-w-0 truncate">{displayPhone}</span>
                  </div>
                  <div className="flex min-w-0 items-center gap-2">
                    <MapPin className="size-[18px] shrink-0 text-[color:var(--brand-primary)]" aria-hidden />
                    <span className="min-w-0 break-words">{displayLocation}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="w-full min-w-0 max-w-full shrink-0 space-y-2.5 overflow-hidden border-t border-[#E5E7EB] pt-4 text-sm max-[599px]:text-xs lg:w-[280px] lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
              <MetaRow label="Application Date" value={applicationDate?.trim() || "—"} />
              {jobId?.trim() ? <MetaRow label="Job ID" value={jobId.trim()} breakAll /> : null}
              <MetaRow label="Source" value={source?.trim() && source.trim() !== "—" ? source.trim() : "—"} />
              <div className="flex min-w-0 items-center justify-between gap-3">
                <span className="shrink-0 text-[#6B7280]">Current Status</span>
                {displayStatus && displayStatus !== "—" ? (
                  <span className="inline-flex max-w-[60%] whitespace-normal break-words rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-medium text-[#166534]">
                    {displayStatus}
                  </span>
                ) : (
                  <span className="font-semibold text-[#012352]">—</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="min-w-0 max-w-full overflow-hidden rounded-lg border border-[#E5E7EB] bg-white p-4 max-[599px]:p-3 sm:p-5">
          <h2 className="text-base font-semibold text-[#012352] max-[599px]:text-sm">
            Overall Hiring Progress
          </h2>
          <div className="mt-4 min-w-0">
            <div className="h-3 w-full max-w-full overflow-hidden rounded-full bg-[#E5E7EB]">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${percent}%`,
                  backgroundColor: "var(--brand-primary)",
                }}
              />
            </div>
            <p className="mt-2 break-words text-sm text-[#6B7280] max-[599px]:text-xs">
              {progressInProgress != null ? `${progressInProgress} In Progress` : "—"}
              {" • "}
              {progressUpcoming != null ? `${progressUpcoming} Upcoming` : "—"}
            </p>
          </div>
          <div className="mt-6 flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm max-[599px]:mt-4 max-[599px]:text-xs sm:gap-3">
            <span className="min-w-0 font-semibold text-[#012352]">
              {progressPercent == null ? "Progress available on Profile" : `${percent}% Completed`}
            </span>
            <span className="shrink-0 text-[#6B7280]">{progressDate?.trim() || "—"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetaRow({
  label,
  value,
  breakAll = false,
}: {
  label: string;
  value: string;
  breakAll?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <span className="shrink-0 text-[#6B7280]">{label}</span>
      <span
        className={`min-w-0 max-w-[65%] text-right font-semibold text-[#012352] ${
          breakAll ? "break-all" : "truncate"
        }`}
        title={value}
      >
        {value}
      </span>
    </div>
  );
}
