"use client";

import { withScreenCache, useScreenState, useScreenLoading } from "@/lib/caching/screen-cache";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { HireStageBoard } from "@/app/admin_recruiter/components/hire-stage/HireStageBoard";
import { HireJourneyThemeProvider } from "@/app/admin_recruiter/components/hire-stage/HireJourneyTheme";
import {
  CANDIDATE_PIPELINE_REFRESH_EVENT,
  dispatchCandidatePipelineRefresh,
  type CandidatePipelineRefreshDetail,
} from "@/lib/admin/candidate-pipeline-events";
import {
  fetchStaffDetailJson,
  invalidateStaffDetailCache,
  prefetchStaffDetail,
  workerProfileApiUrl,
} from "@/lib/admin/staff-detail-fetch-cache";
import {
  APPLICATION_STAGE_ASSIGNMENTS_URL,
  APPLICATION_STATUS_CATALOG_URL,
  type KnownStageApplication,
} from "@/app/admin_recruiter/components/StageStatusSequenceButtons";
import type { HireStageSidebarProfile } from "@/app/admin_recruiter/components/hire-stage/HireStageSidebar";
import type { CandidateProfilePayload } from "@/lib/admin/candidate-profile-view";
import { workTypeSummaryLabel } from "@/lib/admin/candidate-profile-view";
import {
  POST_HIRE_UNASSIGNED_MESSAGE,
  PRE_HIRE_UNASSIGNED_MESSAGE,
} from "@/lib/onboarding/assigned-workflow-steps";
import type { CandidateWorkflowPhaseView } from "@/lib/onboarding/candidate-workflow-phase-view";
import { POST_HIRE_LOCKED_TAB_MESSAGE, EMPLOYMENT_JOURNEY_STAGES } from "@/lib/onboarding/workflow-phase-groups";

type HireTab = "pre_hire" | "post_hire";

/** Picks up candidate-side progress (e.g. a submitted form) without a page reload. */
const BACKGROUND_REFRESH_MS = 30_000;

function formatAppliedDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { timeZone: "America/New_York", 
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function buildSidebarProfile(
  profile: CandidateProfilePayload | null,
  view: CandidateWorkflowPhaseView | null
): HireStageSidebarProfile & { email?: string | null; phone?: string | null } {
  const candidate = profile?.candidate;
  const primaryApp = profile?.applications?.[0] ?? null;
  const workTypeRaw = primaryApp?.workType || profile?.workTypeSummary?.[0]?.key || null;

  // Prefer the specific application status, then overall dynamic status, then candidate fallback
  const statusLabel = view?.primaryApplication?.statusName
    || primaryApp?.statusName
    || profile?.stats?.overallStatus
    || candidate?.statusLabel
    || candidate?.status
    || null;

  const jobName = primaryApp?.jobTitle?.trim() || null;
  const jobPayRate = primaryApp?.jobPostingPayRate?.trim() || null;
  const agreedPayRate = primaryApp?.agreedPayRate?.trim() || null;

  return {
    name: candidate?.name?.trim() || "Candidate",
    role: candidate?.role?.trim() || jobName || "",
    statusLabel,
    photoUrl: candidate?.profilePhotoUrl ?? null,
    workType: workTypeRaw ? workTypeSummaryLabel(workTypeRaw) : null,
    department: primaryApp?.companyName?.trim() || null,
    location: candidate?.location?.trim() || null,
    source: primaryApp?.referenceSource ?? null,
    dateApplied: formatAppliedDate(primaryApp?.appliedAt),
    jobName,
    jobRequisitionId: primaryApp?.jobRequisitionId?.trim() || null,
    jobPayRate,
    agreedPayRate,
    email: candidate?.email ?? null,
    phone: candidate?.phone ?? null,
  };
}

  function HireJourneyClient({
  workerId,
  embeddedPhase,
  layout = "page",
}: {
  workerId: string;
  /** Render inside a candidate detail tab. Hides the standalone page chrome and phase pills. */
  embeddedPhase?: HireTab;
  /**
   * `page` — full hire-journey screen.
   * `tab` — embed under worker/candidate profile tabs (keeps Pre/Post toggle, no page chrome).
   */
  layout?: "page" | "tab";
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab = embeddedPhase ?? (searchParams.get("tab") === "post_hire" ? "post_hire" : "pre_hire");
  const [tab, setTab] = useScreenState<HireTab>("HireJourneyClient.tab", initialTab);
  const embedded = embeddedPhase != null;
  const compact = layout === "tab";
  const [profile, setProfile] = useScreenState<CandidateProfilePayload | null>("HireJourneyClient.profile", null, true);
  const [view, setView] = useScreenState<CandidateWorkflowPhaseView | null>("HireJourneyClient.view", null);
  const [statusOverride, setStatusOverride] = useState<{
    statusId: string;
    statusName: string;
  } | null>(null);
  const [loading, setLoading] = useScreenLoading(true, "HireJourneyClient.profile");
  const [error, setError] = useState<string | null>(null);
  const localRefreshRef = useRef(false);

  const load = useCallback(async (options?: { silent?: boolean; bust?: boolean }) => {
    if (!workerId) return;
    const silent = options?.silent === true;
    const bust = options?.bust === true || silent;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    const profileUrl = `/api/admin/candidates/${encodeURIComponent(workerId)}/profile?view=journey`;
    const phaseUrl = `/api/admin/candidates/${encodeURIComponent(workerId)}/workflow-phases`;
    // Status catalog is the same for every stage. Start it with the journey
    // so the open stage can render statuses without a second waterfall.
    prefetchStaffDetail(APPLICATION_STATUS_CATALOG_URL);
    prefetchStaffDetail(APPLICATION_STAGE_ASSIGNMENTS_URL);
    try {
      const profilePromise = fetchStaffDetailJson<CandidateProfilePayload & { error?: string }>(
        profileUrl,
        { bust }
      ).catch(() => null);
      const phaseResult = await fetchStaffDetailJson<CandidateWorkflowPhaseView & { error?: string }>(
        phaseUrl,
        { bust }
      );
      if (!phaseResult.ok) {
        throw new Error(phaseResult.payload.error || "Failed to load hire workflow");
      }
      setView(phaseResult.payload);
      if (!silent) setLoading(false);

      const profileResult = await profilePromise;
      if (profileResult?.ok) {
        setProfile(profileResult.payload);
        const loadedStatusName = profileResult.payload.applications?.[0]?.statusName?.trim();
        const loadedPhaseStatusId = phaseResult.payload.primaryApplication?.statusId?.trim();
        setStatusOverride((current) => {
          if (!current) return null;
          if (loadedPhaseStatusId && loadedPhaseStatusId === current.statusId) return null;
          if (loadedStatusName && loadedStatusName === current.statusName) return null;
          return current;
        });
      } else if (!silent) {
        setProfile(null);
      }
    } catch (err) {
      if (silent) {
        console.warn("[hire-journey] background refresh failed", err);
        return;
      }
      setError(err instanceof Error ? err.message : "Failed to load hire journey");
      setView(null);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [setLoading, setProfile, setView, workerId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void load({ silent: true });
    };
    const timer = window.setInterval(refreshIfVisible, BACKGROUND_REFRESH_MS);
    window.addEventListener("focus", refreshIfVisible);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshIfVisible);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [load]);

  useEffect(() => {
    function handlePipelineRefresh(event: Event) {
      const detail = (event as CustomEvent<CandidatePipelineRefreshDetail>).detail;
      if (detail?.workerId === workerId && !localRefreshRef.current) {
        void load({ silent: true, bust: true });
      }
    }
    window.addEventListener(CANDIDATE_PIPELINE_REFRESH_EVENT, handlePipelineRefresh);
    return () => {
      window.removeEventListener(CANDIDATE_PIPELINE_REFRESH_EVENT, handlePipelineRefresh);
    };
  }, [load, workerId]);

  useEffect(() => {
    if (embeddedPhase) return;
    const next = searchParams.get("tab") === "post_hire" ? "post_hire" : "pre_hire";
    setTab(next);
    setError(null);
  }, [embeddedPhase, searchParams, setTab]);

  const openPostHireTab = useCallback(() => {
    if (embedded && !compact) {
      router.push(`/admin_recruiter/new/post-hire/${encodeURIComponent(workerId)}`);
      return;
    }
    setTab("post_hire");
  }, [compact, embedded, router, setTab, workerId]);

  const refreshJourney = useCallback(async () => {
    // Bust worker-profile cache so header/profile progress rematch the board.
    invalidateStaffDetailCache(workerProfileApiUrl(workerId));
    invalidateStaffDetailCache(workerId);
    // Refresh the header immediately, even if the journey reload is slow.
    localRefreshRef.current = true;
    try { dispatchCandidatePipelineRefresh(workerId); }
    finally { localRefreshRef.current = false; }
    await load({ silent: true, bust: true });
  }, [load, workerId]);

  const sidebarProfile = useMemo(() => {
    const base = buildSidebarProfile(profile, view);
    if (!statusOverride?.statusName) return base;
    return { ...base, statusLabel: statusOverride.statusName };
  }, [profile, view, statusOverride]);
  const phaseApplication = view?.primaryApplication ?? null;
  const primaryApplication = profile?.applications?.[0] ?? null;
  // Prefer hire-journey phase application (in-context job) over newest list row (BUG-189).
  const applicationId = phaseApplication?.id ?? primaryApplication?.id ?? null;
  const knownApplication: KnownStageApplication | null = phaseApplication
    ? {
        status_id: statusOverride?.statusId ?? phaseApplication.statusId,
        status: statusOverride?.statusName ?? phaseApplication.status,
        workflow_id: phaseApplication.workflowId,
      }
    : null;

  const handleStatusChanged = useCallback(
    (next: { statusName: string; statusId: string }) => {
      setStatusOverride({ statusId: next.statusId, statusName: next.statusName });
      setProfile((current) => {
        if (!current?.applications?.length) return current;
        const [first, ...rest] = current.applications;
        return {
          ...current,
          applications: [
            {
              ...first,
              statusName: next.statusName,
              status: next.statusName,
            },
            ...rest,
          ],
        };
      });
      setView((current) => {
        if (!current?.primaryApplication) return current;
        return {
          ...current,
          primaryApplication: {
            ...current.primaryApplication,
            statusId: next.statusId,
            status: next.statusName,
            statusName: next.statusName,
          },
        };
      });
      invalidateStaffDetailCache(workerProfileApiUrl(workerId));
      dispatchCandidatePipelineRefresh(workerId, next);
    },
    [setProfile, setView, workerId]
  );
  const postHireVisible = Boolean(view?.postHireVisible);
  const postHireBlock = view?.postHire ?? null;
  const workflowHasPostHire = view ? view.workflowHasPostHireSteps : true;
  const activeTab: HireTab = embeddedPhase
    ? embeddedPhase
    : workflowHasPostHire
      ? tab
      : "pre_hire";

  function selectTab(next: HireTab) {
    if (next === "post_hire" && (!workflowHasPostHire || (!postHireVisible && !loading))) {
      return;
    }
    setError(null);
    setTab(next);
  }

  const board =
    activeTab === "post_hire" ? (
      !postHireVisible ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-6 text-sm text-amber-800">
          {POST_HIRE_LOCKED_TAB_MESSAGE}
        </div>
      ) : (
        <HireStageBoard
          workerId={workerId}
          lifecycle="post_hire"
          loading={loading}
          error={error}
          assigned={postHireBlock?.assigned ?? false}
          emptyMessage={POST_HIRE_UNASSIGNED_MESSAGE}
          steps={postHireBlock?.steps ?? []}
          assignment={postHireBlock?.assignment}
          phaseView={view}
          profile={sidebarProfile}
          activationFailed={Boolean(view?.postHireActivationFailed)}
          applicationId={applicationId}
          jobTitle={primaryApplication?.jobTitle}
        onRetry={() => void load({ bust: true })}
        onScheduled={() => refreshJourney()}
        onWorkflowChanged={() => refreshJourney()}
        onStatusChanged={handleStatusChanged}
      />
      )
    ) : (
      <HireStageBoard
        workerId={workerId}
        lifecycle="pre_hire"
        loading={loading}
        error={error}
        assigned={view?.preHire.assigned ?? false}
        emptyMessage={PRE_HIRE_UNASSIGNED_MESSAGE}
        steps={view?.preHire.steps ?? []}
        assignment={view?.preHire.assignment}
        phaseView={view}
        profile={sidebarProfile}
        applicationId={applicationId}
        knownApplication={knownApplication}
        jobTitle={primaryApplication?.jobTitle}
        onRetry={() => void load({ bust: true })}
        onScheduled={() => refreshJourney()}
        onWorkflowChanged={() => refreshJourney()}
        onStatusChanged={handleStatusChanged}
        onRequestPostHireTab={openPostHireTab}
        onPostHireActivated={async () => {
          await refreshJourney();
          openPostHireTab();
        }}
      />
    );

  const phaseToggle =
    !embedded && workflowHasPostHire ? (
      <div className="flex w-full justify-center">
        <div
          className="inline-flex rounded-full border border-[#E5E7EB] bg-white p-1 shadow-sm"
          role="tablist"
          aria-label="Hire phase"
        >
          {(
            [
              { id: "pre_hire" as const, label: "Pre hire" },
              { id: "post_hire" as const, label: "Post hire" },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            const postLocked = item.id === "post_hire" && !postHireVisible && !loading;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-disabled={postLocked}
                title={postLocked ? POST_HIRE_LOCKED_TAB_MESSAGE : undefined}
                onClick={() => selectTab(item.id)}
                className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
                  active
                    ? "text-white shadow-sm"
                    : postLocked
                      ? "cursor-not-allowed text-[#CBD5E1]"
                      : "text-[#64748B]"
                }`}
                style={
                  active
                    ? {
                        backgroundColor: "var(--brand-primary)",
                      }
                    : undefined
                }
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
    ) : null;

  if (embedded && !compact) {
    return <div className="space-y-4">{board}</div>;
  }

  if (compact) {
    return (
      <HireJourneyThemeProvider>
        <div className="mt-5 space-y-4">
          {phaseToggle}
          {board}
        </div>
      </HireJourneyThemeProvider>
    );
  }

  return (
    <HireJourneyThemeProvider>
    <div className="admin-recruiter-page-pad bg-[#F5F6F8]">
      <div className="admin-recruiter-content-width space-y-4">
        {phaseToggle}
        {board}
      </div>
    </div>
    </HireJourneyThemeProvider>
  );
}

export default withScreenCache<NonNullable<Parameters<typeof HireJourneyClient>[0]>>("candidates", HireJourneyClient, "HireJourneyClient.profile");
