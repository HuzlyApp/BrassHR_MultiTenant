"use client";

import { withScreenCache, useScreenState, useScreenLoading } from "@/lib/caching/screen-cache";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import {
  useCandidateDetailChrome,
  useCandidateDetailChromeActive,
} from "../../../components/CandidateDetailChrome";
import DetailedCandidateHeader from "../../../components/DetailedCandidateHeader";
import DetailedTabs from "../../../components/DetailedTabs";
import CandidateDetailLoader from "../../../components/CandidateDetailLoader";
import { CandidatesAiAnalysisClient } from "@/app/admin_recruiter/candidates/ai-analysis/[workerId]/CandidatesAiAnalysisClient";
import { candidateProfileHref } from "@/app/admin_recruiter/candidates/candidate-links";
import {
  fetchStaffDetailJson,
  workerProfileApiUrl,
} from "@/lib/admin/staff-detail-fetch-cache";

type ProfilePayload = {
  worker?: {
    id?: string;
    first_name?: string | null;
    last_name?: string | null;
    job_role?: string | null;
    status?: string | null;
    status_label?: string | null;
    profile_photo_url?: string | null;
    email?: string | null;
  };
  job_title?: string | null;
  job_requisition_id?: string | null;
  error?: string;
};

function AiAnalysisTabContent({ applicantId }: { applicantId: string }) {
  return (
    <CandidatesAiAnalysisClient
      workerId={applicantId}
      backHref={candidateProfileHref(applicantId)}
      embedded
    />
  );
}

  function CandidateDetailAiAnalysisPage() {
  const params = useParams<{ id: string }>();
  const applicantId = params?.id?.trim() ?? "";
  const chromeActive = useCandidateDetailChromeActive();
  const chrome = useCandidateDetailChrome();
  const [profile, setProfile] = useScreenState<ProfilePayload | null>("CandidateDetailAiAnalysisPage.profile", null, true);
  const [loading, setLoading] = useScreenLoading(!chromeActive, "CandidateDetailAiAnalysisPage.profile");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!applicantId || chromeActive) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchStaffDetailJson<ProfilePayload>(
          workerProfileApiUrl(applicantId)
        );
        if (!result.ok) throw new Error(result.payload.error || "Failed to load candidate");
        if (!cancelled) setProfile(result.payload);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load candidate");
          setProfile(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [applicantId, chromeActive, setLoading, setProfile]);

  const worker = chromeActive ? chrome?.profile?.worker : profile?.worker;
  const name = `${worker?.first_name ?? ""} ${worker?.last_name ?? ""}`.trim();
  const jobTitle =
    (chromeActive ? chrome?.profile?.job_title : profile?.job_title)?.trim() || "";
  const jobRequisitionId =
    (chromeActive ? chrome?.profile?.job_requisition_id : profile?.job_requisition_id)?.trim() ||
    "";
  const headerRole = jobTitle || "—";
  const headerRoleHref = jobRequisitionId
    ? `/admin_recruiter/jobs/${encodeURIComponent(jobRequisitionId)}`
    : null;

  if (!applicantId) {
    return (
      <div className="admin-recruiter-page-pad">
        <div className="admin-recruiter-content-width rounded-xl border border-[#E5E7EB] bg-white px-4 py-6 text-sm text-[#667085]">
          Missing candidate id.
        </div>
      </div>
    );
  }

  const analysis = (
    <Suspense
      fallback={
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-4 py-6 text-sm text-[#667085]">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading AI analysis…
        </div>
      }
    >
      <AiAnalysisTabContent applicantId={applicantId} />
    </Suspense>
  );

  if (chromeActive) {
    return analysis;
  }

  return (
    <div className="admin-recruiter-page-pad">
      <div className="admin-recruiter-content-width">
        {error ? (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        ) : null}

        {loading && !profile ? (
          <CandidateDetailLoader label="Loading candidate..." />
        ) : (
          <>
            <DetailedCandidateHeader
              name={name}
              role={headerRole}
              roleHref={headerRoleHref}
              profilePhotoUrl={worker?.profile_photo_url}
              workerId={applicantId}
              candidateEmail={worker?.email}
              aiAnalysisHref={null}
            />
            <DetailedTabs
              applicantId={applicantId}
              activeTab="AI Analysis"
              workerStatus={worker?.status ?? null}
            />
            {analysis}
          </>
        )}
      </div>
    </div>
  );
}

export default withScreenCache("candidates", CandidateDetailAiAnalysisPage, "CandidateDetailAiAnalysisPage.profile");
